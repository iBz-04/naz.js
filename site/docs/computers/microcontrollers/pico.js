// The Pico: the whole board, its parts lifted off and named.
import { Vector3 } from 'naz.js';
import { BoardModel, Figure, palette, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { PICO } from './layouts/pico.js';
import { VIEWS, columns, turner } from './shared.js';

const GREENS = { mask: '#125A37', pour: '#1E7B4B', track: '#2A8F5A', via: '#6FB38C', pad: '#E6B75A', substrate: '#CDBB6C' };

const PARTS = [
	[ 'usb', 6, 'USB socket', [ 0, - 1, 2.5 ]], [ 'mcu', 12, 'microcontroller', [ 0, 0, 0.9 ]], [ 'flash', 8, 'flash memory', [ 0, 0, 0.6 ]], [ 'crystal', 7, 'crystal', [ 0, 0, 0.75 ]],
	[ 'button', 8, 'button', [ 0, 0, 2.4 ]], [ 'LED', 5, 'light', [ 0, 0, 0.6 ]], [ 'regulator', 8, 'voltage regulator', [ 0, 0, 0.75 ]], [ 'inductor', 5, 'coil', [ 0, 0, 1.2 ]], [ 'diode', 4, 'diode', [ 0, 0, 0.95 ]]
];

export const figures = [
	{
		id: 'pico-board',
		title: 'The Raspberry Pi Pico',
		text: 'The Raspberry Pi Pico does the same work as the Uno on a board less than a third of its size, and it can also be soldered flat onto a larger board, because every contact along its edge is a hole for a pin and a plated half-round notch at the same time.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const s = stage(), board = new BoardModel( PICO, { separate: [ 'LED' ], colors: GREENS, thickness: 1 } ), centre = new Vector3( 26, 10.5, 0 ), turn = turner( s.control );
			s.control.quaternion.copy( VIEWS.corner );
			s.root.add( board.root );
			const fig = new Figure( container, {
				aspect: 1.7,
				animated: true,
				control: s.control,
				label: 'A Raspberry Pi Pico board with its light blinking',
				params: { view: 0 },
				onParam( f, key, value ) {

					const view = [ VIEWS.corner, VIEWS.above, VIEWS.below ][ value ];
					if ( f.playing ) turn.to( view );
					else s.control.setQuaternion( view );

				},
				update: ( f, dt ) => turn.step( dt ),
				draw( f ) {

					board.light( 'LED', f.time % 1 < 0.5 ? 1 : 0, '#63E06A' );
					s.frame( f, 17, centre );
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'From a corner', 'From above', 'From below' ], { label: 'Where the board is seen from' } );
			return fig;

		}
	},
	{
		id: 'pico-parts',
		title: 'What is on the Pico',
		text: 'The microcontroller here keeps no program of its own, so the board gives it a separate flash memory to read one from, and a small regulator with a coil beside it makes the three volts the chips need out of anything from two to five, which lets the board run from two batteries.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 0.8, 0.14, 0.2 ] } ), board = new BoardModel( PICO, { separate: PARTS.map( ( p ) => p[ 0 ] ), colors: GREENS, thickness: 1 } ), centre = new Vector3();
			s.root.add( board.root );
			const names = columns( PARTS.map( ( [ part, , text, at ] ) => [ text, board.parts.get( part ), ...at, part === 'mcu' ? P.c5 : undefined ] ), 0.62 );
			const fig = new Figure( container, {
				aspect: 1.7,
				control: s.control,
				label: 'A Raspberry Pi Pico board whose parts are lifted off it and named',
				params: { t: 0.75 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					for ( let i = 0; i < PARTS.length; i ++ ) board.lift( PARTS[ i ][ 0 ], PARTS[ i ][ 1 ] * t );
					s.frame( f, 19.5, centre.set( 26, 10.5, 4 * t ) );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.15, 0.5, f.params.t ) );

				}
			} );
			fig.slider( slider, 't', { label: 'How far the board is taken apart', color: P.c3 } );
			return fig;

		}
	}
];
