// The silicon: turned over to show its circuits, with the blocks its maker names.
import { Vector3 } from 'naz.js';
import { Figure, label, labelSize, palette, place, shade, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper, shape } from '../microcontrollers/shared.js';
import { BLOCK_COLORS, processorModel } from './model.js';

const AXIS = new Vector3( 0, 1, 0 );

export const figures = [
	{
		id: 'cpu-silicon',
		title: 'The face of the silicon',
		text: 'Turn the silicon over and the circuits come into view, 1.4 billion transistors on 177 square millimetres, and although a processor is named for its cores, the four of them together take up only about a third of it, hardly more than the graphics at the far end, while the cache that they share lies along their whole length so that each core has a part of it next to it, and the system agent at the near end holds the controllers for the memory, the displays and the devices outside.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 0.5, 0, Math.PI / 2 ] } ), cpu = processorModel(), middle = new Vector3(), chip = cpu.silicon.root;
			s.root.add( chip );
			chip.position.set( 0, 0, 0 );
			const keep = keeper( chip ), spot = { x: 0, y: 0, z: 0, visible: false };
			// each name is written on its own block
			const names = [[ 'graphics', 'graphics' ], [ 'core', 'core0' ], [ 'core', 'core1' ], [ 'core', 'core2' ], [ 'core', 'core3' ], [ 'shared cache', 'cache' ], [ 'system\nagent', 'agent' ], [ 'memory I/O', 'memory' ]].map( ( [ text, name ] ) => [ text.split( '\n' ), cpu.silicon.centre( name ), shade( BLOCK_COLORS[ name ], 0.72 ) ] );
			const fig = new Figure( container, {
				aspect: shape( 1.45 ),
				control: s.control,
				label: 'The silicon of a processor turned over to show its circuits, with its blocks named',
				params: { t: 1 },
				draw( f, ctx ) {

					const t = f.params.t;
					chip.quaternion.setFromAxisAngle( AXIS, Math.PI * smoothstep( 0, 1, t ) );
					s.frame( f, keep( f, s.control.quaternion, middle, 7.6 ), middle );
					f.renderScene( s.scene, s.camera );
					const alpha = smoothstep( 0.85, 1, t ), size = labelSize( 15 );
					for ( const [ lines, [ x, y, z ], color ] of names ) {

						place( f, chip, s.camera, x, y, z, spot );
						for ( let i = 0; i < lines.length; i ++ ) label( ctx, lines[ i ], spot.x, spot.y + ( i - ( lines.length - 1 ) / 2 ) * size * 1.15, { color, size, alpha } );

					}


				}
			} );
			fig.slider( slider, 't', { label: 'How far the silicon is turned over', color: P.c3 } );
			return fig;

		}
	}
];


