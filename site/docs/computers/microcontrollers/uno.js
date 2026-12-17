// The Uno: the whole board, what is on it, and the path from its processor to a light.
import { Vector3 } from 'naz.js';
import { BoardModel, Figure, label, labelSize, palette } from 'naz.js/explain';
import { stage } from '../../common.js';
import { UNO } from './layouts/uno.js';
import { boardFigure, keeper, partsFigure, shape } from './shared.js';

// how high each part is lifted when the board is taken apart, and the point on it that its name leads to
const PARTS = [
	[ 'X2', 10, 'USB socket', [ 0, - 4, 10.9 ]], [ 'X1', 6, 'power socket', [ 0, 4, 10.9 ]], [ 'U1', 9, 'voltage regulator', [ 0, 0, 1.6 ]], [ 'F1', 9, 'fuse', [ 0, 0, 0.8 ]],
	[ 'PC1', 12, null ], [ 'PC2', 12, 'capacitors', [ 0, 0, 5.8 ]], [ 'U3', 10, 'USB chip', [ 0, 0, 0.9 ]], [ 'Y1', 14, 'crystal', [ 0, 0, 3.6 ]], [ 'RESET', 24, 'reset button', [ 0, 0, 4.9 ]],
	[ 'socket', 7, 'chip socket', [ - 17, - 3.8, 4.2 ]], [ 'mcu', 22, 'microcontroller', [ 6, 0, 8 ], palette().c5 ], [ 'IOH', 16, 'pin sockets', [ 8, 0, 8.5 ]], [ 'IOL', 16, null ], [ 'POWER', 7, null ], [ 'AD', 7, null ],
	[ 'ICSP', 13, 'programming pins', [ 0, 0, 8.5 ]], [ 'ICSP1', 20, null ]
];

const LAMP = '#FFC928', GREEN = '#63E06A';

export const figures = [
	{
		id: 'uno-board',
		title: 'The whole board',
		text: 'This is the Arduino Uno, the board on which a great many people write their first program for a microcontroller, and here it is running the smallest one there is, which switches the yellow light beside pin 13 on for a second and off for a second for as long as the board has power.',
		controls: [ 'segmented' ],
		build: ( container, viewEl ) => boardFigure( container, viewEl, {
			layout: UNO, lights: [[ 'L', LAMP, 1 ], [ 'ON', GREEN, 0 ]], half: 31.5, centre: [ 31.8, 26.7, 2 ], aspect: 1.35, label: 'An Arduino Uno board with one of its lights blinking'
		} )
	},
	{
		id: 'uno-parts',
		title: 'What is on the board',
		text: 'Only one part of the board is the microcontroller, and the slider lifts it out of its socket along with everything that serves it, which is a regulator that turns whatever arrives at the power socket into a steady five volts, a second chip that speaks USB to your computer, a crystal that keeps the time, and the rows of sockets that bring the pins of the microcontroller out to where a wire can reach them.',
		controls: [ 'slider' ],
		build: ( container, slider ) => partsFigure( container, slider, {
			layout: UNO, parts: PARTS, euler: [ - 0.78, 0.16, 0.24 ], half: 41, centre: [ 31.5, 26.7, 9 ], aspect: 1.3, label: 'An Uno board whose parts are lifted off it and named'
		} )
	},
	{
		id: 'uno-pin13',
		title: 'From the chip to the light',
		text: 'When the program sets pin 13 high, the microcontroller connects one of its legs to five volts, and the copper that carries <span class="naz-c1">this signal</span> takes it to the socket marked 13, to the programming pins and to a small amplifier, which switches <span class="naz-c5">a second track</span> that feeds the light through a resistor, so that whatever you plug into the socket cannot dim the light.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ - 0.35, 0, 0 ] } ), board = new BoardModel( UNO, { separate: [ 'L', 'ON', 'mcu' ] } ), centre = new Vector3( 31.8, 25.5, 0 );
			s.root.add( board.root );
			const keep = keeper( board.root );
			board.light( 'ON', 1, GREEN );
			const signal = board.trace( [ 'D13' ], P.c1 ), feed = board.trace( [ 'L13', 'n1' ], P.c5 );
			return new Figure( container, {
				aspect: shape( 1.35 ),
				animated: true,
				control: s.control,
				label: 'The tracks that run from the microcontroller to pin 13 and to the light beside it, marked in colour while the light blinks',
				draw( f, ctx ) {

					const on = f.time % 2 < 1;
					board.light( 'L', on ? 1 : 0, LAMP );
					signal.visible = feed.visible = on;
					s.frame( f, keep( f, s.control.quaternion, centre, 30 ), centre );
					f.renderScene( s.scene, s.camera );
					const size = labelSize( 18 );
					label( ctx, on ? 'pin 13 is high' : 'pin 13 is low', f.width / 2, f.height - size, { color: on ? P.c1 : P.muted, size } );

				}
			} );

		}
	}
];
