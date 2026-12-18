// The brain as a whole: the organ in a man's head as it was measured, and then the parts deep inside it that the rest of the article
// sets to work.
import { Vector3 } from 'naz.js';
import { Figure, palette } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper } from '../../computers/microcontrollers/shared.js';
import { wide } from '../../computers/panes.js';
import { CORTEX, PARTS, anchor, brainModel, loadBrain, opacity } from './brain.js';

const SURFACE = [ 'frontal', 'motor', 'parietal', 'temporal', 'occipital', 'cerebellum', 'pons' ];
const INSIDE = [ 'thalamus', 'amygdala', 'hippocampus', 'hypothalamus', 'colliculus' ];

export const figures = [
	{
		id: 'brain',
		title: 'The organ',
		text: 'This is the brain of a grown man as it was measured slice by slice, about 18 centimetres from front to back and 1.4 kilograms in the head, and its wrinkled outer layer, the <span class="naz-c4">cortex</span>, holds most of its 86 billion neurons, folded so that a sheet the size of a large napkin fits in the skull, while the slider looks through the cortex at the parts deep inside that the rest of this article sets to work, the <span class="naz-c3">thalamus</span> that passes on what the senses report, the <span class="naz-c5">amygdala</span> that raises the alarm, the <span class="naz-c0">hippocampus</span> that stores what happened and the <span class="naz-c2">hypothalamus</span> that turns the body to act.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 1.25, 0.05 ] } ), middle = new Vector3( 0, 4, 0 );
			let keep = null, outer = null, inner = null;
			const model = brainModel( { ghost: 1, ready: () => fig.invalidate() } );
			s.root.add( model.root );
			loadBrain().then( ( brain ) => {

				keep = keeper( model.root, middle );
				const tag = ( key, outside, color ) => [ PARTS[ key ].name, model.root, ...anchor( brain.geometries[ key ], outside ), color ];
				outer = columns( SURFACE.map( ( k ) => tag( k, true ) ) );
				inner = columns( INSIDE.map( ( k ) => tag( k, false, k === 'amygdala' ? P.c5 : undefined ) ) );
				fig.invalidate();

			} );
			const view = { width: 0, height: 0 };
			const fig = new Figure( container, {
				aspect: wide( 1.5, 1 ),
				control: s.control,
				label: 'A human brain seen from the left, which can be turned, with a slider that fades its outer layer to show the parts inside',
				params: { inside: 0 },
				draw( f, ctx ) {

					if ( ! keep ) return;
					const t = f.params.inside, m = model.meshes;
					for ( const key of CORTEX ) opacity( m[ key ], 1 - 0.86 * t );
					opacity( m.cerebellum, 1 - 0.7 * t );
					m.white.visible = m.callosum.visible = m.striatum.visible = t < 0.02;
					view.width = f.width;
					view.height = f.height;
					s.frame( view, keep( view, 0 ) * 0.92, middle );
					f.renderScene( s.scene, s.camera );
					outer( view, ctx, s.camera, 1 - Math.min( 1, t * 2.5 ) );
					inner( view, ctx, s.camera, Math.max( 0, t * 2.5 - 1.5 ) );

				}
			} );
			fig.slider( slider, 'inside', { label: 'Look inside', color: P.c3, format: ( v ) => v < 0.05 ? 'the outside' : v > 0.95 ? 'the parts inside' : 'looking through' } );
			return fig;

		}
	}
];
