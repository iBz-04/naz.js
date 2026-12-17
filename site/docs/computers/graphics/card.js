// The card: whole, as it is sold, and taken apart into its layers.
import { Vector3 } from 'naz.js';
import { Figure, palette, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { VIEWS, columns, keeper, shape, turner } from '../microcontrollers/shared.js';
import { cardModel } from './model.js';

// how far each layer is moved when the card is taken apart; the bracket goes sideways
const LIFT = { shell: 168, fan: 112, sink: 78, frame: 44, pads: 22, chip: 16, back: - 40 }, ASIDE = - 34;

export const figures = [
	{
		id: 'gpu-whole',
		title: 'The whole card',
		text: 'Almost everything you see of a graphics card is there to keep it cool, since the shell of cast aluminium, the window that shows the fins and the fan that draws air in from above all belong to the cooler, and the card itself is the thin board along the bottom, 267 millimetres long, of which only the row of gold contacts for the slot shows.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const s = stage(), card = cardModel(), middle = new Vector3( 0, 0, 15 ), turn = turner( s.control ), views = [ VIEWS.corner, VIEWS.above, VIEWS.below ];
			s.control.quaternion.copy( VIEWS.corner );
			s.root.add( card.root );
			const keep = keeper( card.root );
			const fig = new Figure( container, {
				aspect: shape( 1.8 ),
				animated: true,
				control: s.control,
				label: 'A graphics card with its cooler, which can be turned over to show its back',
				params: { view: 0 },
				onParam( f, key, value ) {

					if ( f.playing ) turn.to( views[ value ] );
					else s.control.setQuaternion( views[ value ] );

				},
				update( f, dt ) {

					turn.step( dt );
					card.cooler.fan.rotation.z -= dt * 2;

				},
				draw( f ) {

					s.frame( f, keep( f, s.control.quaternion, middle, 62 ), middle );
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'From a corner', 'From above', 'From below' ], { label: 'Where the card is seen from' } );
			return fig;

		}
	},
	{
		id: 'gpu-apart',
		title: 'Layer by layer',
		text: 'Lift the layers off one another and the order becomes clear, because the processor in the middle of the board touches a vapour chamber, a flat sealed box in which a little liquid carries the heat sideways, the chamber carries the fins, and around both lies a black frame that presses on the memory and the power supply through soft pads, so that every part that gets hot has a path for its heat to take.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 1.12, 0.1, 0.34 ] } ), { root, board, chip, cooler } = cardModel(), middle = new Vector3(), keep = keeper( root );
			s.root.add( root );
			const set = ( t ) => {

				cooler.shell.position.z = LIFT.shell * t;
				cooler.fan.position.z = LIFT.fan * t;
				cooler.sink.root.position.z = LIFT.sink * t;
				cooler.frame.position.z = LIFT.frame * t;
				cooler.pads.position.z = LIFT.pads * t;
				chip.root.position.z = LIFT.chip * t;
				cooler.back.position.z = LIFT.back * t;
				cooler.bracket.position.x = ASIDE * t;

			};

			set( 1 );
			const apart = keeper( root ).box;
			const names = columns( [
				[ 'shell', cooler.shell, 90, 42, 33 ], [ 'window', cooler.shell, - 60, 10, 32 ], [ 'fan', cooler.fan, 30, - 14, 14 ], [ 'fins', cooler.sink.root, - 60, - 39.5, 16 ], [ 'vapour chamber', cooler.sink.root, - 70, - 41, 6, P.c4 ],
				[ 'frame', cooler.frame, 92, 20, 8 ], [ 'pads', cooler.pads, 60, - 40, 2 ], [ 'processor', chip.carrier, - 8, - 21, 2.2, P.c5 ], [ 'board', board.root, 110, - 40, 0 ], [ 'bracket', cooler.bracket, - 134.5, - 30, 25 ], [ 'back plate', cooler.back, 60, - 40, - 3 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.05 ),
				control: s.control,
				label: 'A graphics card taken apart into its shell, fan, fins, frame, processor, board, bracket and back plate',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					set( t );
					middle.set( 0, 0, 15 + 64 * t );
					s.frame( f, keep( f, s.control.quaternion, middle, 62, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.35, 0.7, f.params.t ) );

				}
			} );
			fig.slider( slider, 't', { label: 'How far the card is taken apart', color: P.c3 } );
			return fig;

		}
	}
];
