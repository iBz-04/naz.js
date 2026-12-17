// The circuit board: what stands on it and what each part is for.
import { Vector3 } from 'naz.js';
import { Figure, palette, recolor } from 'naz.js/explain';
import { stage } from '../../common.js';
import { VIEWS, columns, keeper, shape, turner } from '../microcontrollers/shared.js';
import { CHOKES, MEMORY, SWITCHES } from './layouts/board.js';
import { at, boardModel, packageModel } from './model.js';

// the parts that each choice marks, which material of theirs takes the colour, and what is written beside them
const GROUPS = [
	{ parts: MEMORY.map( ( m ) => m[ 0 ] ), key: 'plastic', color: 'c5', names: [[ 'memory', ...at( 47.6, 40.8 ), 1.1 ], [ 'empty place', ...at( 145.2, 59.2 ), 0.2 ]] },
	{ parts: [ ...CHOKES.map( ( c ) => c[ 0 ] ), 'J12', 'J13' ], key: { J12: 'plastic', J13: 'plastic', other: 'grey' }, color: 'c4', also: { parts: SWITCHES.map( ( q ) => q[ 0 ] ), key: 'plastic', color: 'c3' }, names: [[ 'power', ...at( 240, 4 ), 10 ], [ 'switches', ...at( 180, 92 ), 0.8 ], [ 'coils', ...at( 169.8, 88 ), 4 ]] },
	{ parts: [ 'J1', 'J3', 'J4', 'J5' ], key: 'steel', color: 'c2', names: [[ 'DisplayPort', ...at( 4, 24 ), 6.2 ], [ 'HDMI', ...at( 4, 46 ), 6.2 ], [ 'slot', ...at( 90, 109 ), 0 ], [ 'second card', ...at( 50, 3 ), 0 ]] }
];

export const figures = [
	{
		id: 'gpu-board',
		title: 'What stands on the board',
		text: 'Without its cooler the card shows how much of it serves one chip, since the processor sits in the middle with eleven memory chips as close around it as they will go, and most of the right half is a power supply that turns the 12 volts from the cable into the far lower voltage that the processor runs at, which takes a current so large that seven coils and fourteen pairs of switches have to share it.',
		controls: [ 'segmented', 'segmented' ],
		build( container, markEl, viewEl ) {

			const P = palette(), s = stage(), listed = GROUPS.flatMap( ( g ) => [ ...g.parts, ...( g.also ? g.also.parts : [] ) ] ), board = boardModel( listed ), chip = packageModel(), middle = new Vector3(), turn = turner( s.control ), views = [ VIEWS.above, VIEWS.corner, VIEWS.below ];
			s.control.quaternion.copy( VIEWS.above );
			s.root.add( board.root, chip.root );
			const keep = keeper( s.root ), marks = [], names = GROUPS.map( ( g ) => columns( [ ...g.names, [ 'processor', ...at( 97.7, 52 ), 2.5 ]].map( ( [ text, x, y, z ] ) => [ text, board.root, x, y, z ] ) ) );
			GROUPS.forEach( ( g, i ) => {

				for ( const { parts, key, color } of g.also ? [ g, g.also ] : [ g ] ) for ( const name of parts ) {

					const mesh = board.parts.get( name ).userData.materials[ typeof key === 'string' ? key : key[ name ] || key.other ];
					marks.push( { group: i + 1, mesh, plain: `#${ mesh.material.color.getHexString() }`, color: P[ color ] } );

				}

			} );
			const mark = ( choice ) => {

				for ( const m of marks ) recolor( m.mesh, m.group === choice ? m.color : m.plain );

			};

			const fig = new Figure( container, {
				aspect: shape( 1.65 ),
				animated: true,
				control: s.control,
				label: 'The circuit board of a graphics card, on which the memory, the power supply or the sockets can be marked',
				params: { mark: 1, view: 0 },
				onParam( f, key, value ) {

					if ( key === 'mark' ) mark( value );
					else if ( f.playing ) turn.to( views[ value ] );
					else s.control.setQuaternion( views[ value ] );

				},
				update: ( f, dt ) => turn.step( dt ),
				draw( f, ctx ) {

					s.frame( f, keep( f, s.control.quaternion, middle, f.width < 500 ? 178 : 106 ), middle );
					f.renderScene( s.scene, s.camera );
					if ( f.params.mark > 0 ) names[ f.params.mark - 1 ]( f, ctx, s.camera, 1 );

				}
			} );
			mark( 1 );
			fig.segmented( markEl, 'mark', [ 'Plain', 'Memory', 'Power', 'Connections' ], { label: 'What is marked on the board' } );
			fig.segmented( viewEl, 'view', [ 'From above', 'From a corner', 'From below' ], { label: 'Where the board is seen from' } );
			return fig;

		}
	}
];
