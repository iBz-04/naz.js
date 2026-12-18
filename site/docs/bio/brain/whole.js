// The brain as a whole: the organ as it was measured in a man's head, taken apart into its halves and the parts below them, its lobes,
// cut through as a scanner sees it, and the parts deep inside that the rest of the article sets to work.
import { BufferGeometry, Euler, Vector3 } from 'naz.js';
import { Figure, Section, inkedMesh, label, labelSize, mix, palette, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper } from '../../computers/microcontrollers/shared.js';
import { narrow, wide } from '../../computers/panes.js';
import { CORTEX, PARTS, anchor, brainModel, loadBrain, opacity } from './brain.js';

const SURFACE = [ 'frontal', 'motor', 'parietal', 'temporal', 'occipital', 'cerebellum', 'pons' ];
const INSIDE = [ 'thalamus', 'amygdala', 'hippocampus', 'hypothalamus', 'colliculus' ];
const STEM = [ 'midbrain', 'pons', 'medulla' ];

/** A part cut in two along the brain's middle, the two halves sharing the part's points: [ left, right ]. */
function halves( g ) {

	const p = g.attributes.position, index = g.index.array, left = [], right = [];
	for ( let i = 0; i < index.length; i += 3 ) {

		const x = p.getX( index[ i ] ) + p.getX( index[ i + 1 ] ) + p.getX( index[ i + 2 ] );
		( x > 0 ? left : right ).push( index[ i ], index[ i + 1 ], index[ i + 2 ] );

	}

	return [ left, right ].map( ( list ) => {

		const h = new BufferGeometry();
		h.setAttribute( 'position', p );
		h.setAttribute( 'normal', g.attributes.normal );
		h.setIndex( list );
		return h;

	} );

}

const part = ( g, key, o = {} ) => inkedMesh( g, Object.assign( { color: PARTS[ key ].color, cap: 'none', threshold: 58, width: 1, lineTint: 0.5 }, o ) );

/** What each lobe does, as the figure that colours them says it. */
const LOBES = [
	[ 'frontal', '#E8A33D', 'frontal lobe', 'The frontal lobe plans, decides and holds back what should not be done, and keeps in mind what is being worked on.' ],
	[ 'motor', '#D9674E', 'motor and touch', 'The strip at the back of the frontal lobe moves the body, and the strip behind it, in the parietal lobe, feels it, each point on them serving one part of the body.' ],
	[ 'parietal', '#5BA39A', 'parietal lobe', 'The parietal lobe works out where things are and where the body is among them, and does the arithmetic of reaching.' ],
	[ 'temporal', '#5E8FCB', 'temporal lobe', 'The temporal lobe hears and understands words, recognises faces and objects, and on its inner side holds the hippocampus, which stores what happened.' ],
	[ 'occipital', '#9B7BC0', 'occipital lobe', 'The occipital lobe at the back is where what the eyes report is first put together into edges, colours and movement.' ]
];
/** Where each direction of cut is best seen from. */
const VIEWS = [[ 0.2, - 0.75, 0.04 ], [ 1.05, - 0.45, 0 ], [ 0.15, - 1.35, 0.03 ]];

/** Writes text centred under a figure, broken into as many lines as its width needs. */
function wrap( ctx, text, x, y, width, color ) {

	const size = labelSize( 16 ), lines = [];
	ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	let line = '';
	for ( const word of text.split( ' ' ) ) {

		const next = line ? `${ line } ${ word }` : word;
		if ( ctx.measureText( next ).width > width && line ) {

			lines.push( line );
			line = word;

		} else line = next;

	}

	lines.push( line );
	lines.forEach( ( l, i ) => label( ctx, l, x, y + i * size * 1.3, { color, size } ) );

}

const GROUP = { frontal: [ 'frontal', 'orbital' ], motor: [ 'motor', 'touch' ], parietal: [ 'parietal' ], temporal: [ 'temporal', 'fusiform' ], occipital: [ 'occipital' ] };

export const figures = [
	{
		id: 'brain',
		title: 'The organ',
		text: 'This is the brain of a grown man as it was measured slice by slice, about 18 centimetres from front to back and 1.4 kilograms, and the whole of its wrinkled outer layer, the <span class="naz-c4">cortex</span>, is a sheet about two and a half millimetres thick, folded into ridges and grooves so that some 2,400 square centimetres of it fit inside the skull, while the <span class="naz-c4">cerebellum</span> tucked under its back holds most of the brain\'s 86 billion neurons and the <span class="naz-c4">brainstem</span> joins it all to the spinal cord, and the figure can be turned to see it from any side.',
		controls: [],
		build( container ) {

			const s = stage( { euler: [ 0.22, - 1.25, 0.05 ] } ), middle = new Vector3( 0, 4, 0 );
			let keep = null, names = null;
			const model = brainModel( { parts: [ ...CORTEX, ...STEM, 'cerebellum' ], ready: () => fig.invalidate() } );
			s.root.add( model.root );
			loadBrain().then( ( brain ) => {

				keep = keeper( model.root, middle );
				names = columns( SURFACE.map( ( k ) => [ PARTS[ k ].name, model.root, ...anchor( brain.geometries[ k ], true ) ] ) );
				fig.invalidate();

			} );
			const view = { width: 0, height: 0 };
			const fig = new Figure( container, {
				aspect: wide( 1.5, 1 ),
				control: s.control,
				label: 'A human brain seen from the left, which can be turned, with its lobes, cerebellum and brainstem named',
				draw( f, ctx ) {

					if ( ! keep ) return;
					view.width = f.width;
					view.height = f.height;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					names( view, ctx, s.camera, 1 );

				}
			} );
			return fig;

		}
	},
	{
		id: 'apart',
		title: 'Taking it apart',
		text: 'The brain comes apart along a deep cleft into two <span class="naz-c3">hemispheres</span>, each of which feels and moves the opposite side of the body, and they are joined only by the <span class="naz-c0">corpus callosum</span>, a bridge of some 200 million nerve fibres that keeps them talking, while under them the <span class="naz-c4">cerebellum</span>, which times and smooths every movement, and the <span class="naz-c2">brainstem</span>, which runs breathing and the heartbeat and carries every message between the brain and the body, come away from below, and the slider takes it all apart and leaves the thalamus in the middle, where nearly everything the senses report passes through on its way up.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.55, - 0.42, 0.06 ] } ), middle = new Vector3( 0, - 6, 0 ), root = s.root;
			const pieces = [];
			let keep = null, names = null;
			loadBrain().then( ( brain ) => {

				const g = brain.geometries;
				for ( const key of [ ...CORTEX, 'white' ] ) {

					const [ l, r ] = halves( g[ key ] );
					pieces.push( { mesh: part( l, key ), way: [ 1, 0, 0 ] }, { mesh: part( r, key ), way: [ - 1, 0, 0 ] } );

				}

				pieces.push( { mesh: part( g.callosum, 'callosum', { color: '#E8B931' } ), way: [ 0, 0.2, 0 ] } );
				pieces.push( { mesh: part( g.thalamus, 'thalamus' ), way: [ 0, 0, 0 ] }, { mesh: part( g.hypothalamus, 'hypothalamus' ), way: [ 0, - 0.1, 0 ] } );
				pieces.push( { mesh: part( g.cerebellum, 'cerebellum' ), way: [ 0, - 0.55, - 1 ] } );
				for ( const key of STEM ) pieces.push( { mesh: part( g[ key ], key, { color: '#B9D3C4' } ), way: [ 0, - 1.25, - 0.15 ] } );
				for ( const p of pieces ) root.add( p.mesh );
				// frame the brain fully taken apart, so that the view never has to grow as the slider moves
				for ( const p of pieces ) p.mesh.position.set( ...p.way.map( ( v ) => v * 42 ) );
				keep = keeper( root, middle );
				for ( const p of pieces ) p.mesh.position.set( 0, 0, 0 );
				const lift = ( v, k ) => [ v[ 0 ] + k[ 0 ], v[ 1 ] + k[ 1 ], v[ 2 ] + k[ 2 ] ];
				const left = anchor( g.parietal, true ), stem = brain.centres.pons, back = brain.centres.cerebellum, bridge = brain.centres.callosum, relay = brain.centres.thalamus;
				names = [
					[ 'left hemisphere', pieces[ 8 ].mesh, ...left, P.c3 ],
					[ 'corpus callosum', pieces[ pieces.length - 7 ].mesh, ...lift( bridge.toArray(), [ 0, 14, 0 ] ), P.c0 ],
					[ 'thalamus', pieces[ pieces.length - 6 ].mesh, ...relay.toArray(), P.text ],
					[ 'cerebellum', pieces[ pieces.length - 4 ].mesh, ...back.toArray(), P.c4 ],
					[ 'brainstem', pieces[ pieces.length - 2 ].mesh, ...stem.toArray(), P.c2 ]
				];
				names = columns( names );
				fig.invalidate();

			} );
			const view = { width: 0, height: 0 };
			const fig = new Figure( container, {
				aspect: wide( 1.5, 1 ),
				control: s.control,
				label: 'A brain that comes apart into its two hemispheres, the corpus callosum between them, the cerebellum and the brainstem',
				params: { apart: 0.55 },
				draw( f, ctx ) {

					if ( ! keep ) return;
					const t = smoothstep( 0, 1, f.params.apart ) * 42;
					for ( const p of pieces ) p.mesh.position.set( p.way[ 0 ] * t, p.way[ 1 ] * t, p.way[ 2 ] * t );
					view.width = f.width;
					view.height = f.height;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					names( view, ctx, s.camera, smoothstep( 0.15, 0.4, f.params.apart ) );

				}
			} );
			fig.slider( slider, 'apart', { label: 'Take apart', color: P.c3, format: ( v ) => v < 0.05 ? 'together' : v > 0.95 ? 'apart' : 'coming apart' } );
			return fig;

		}
	},
	{
		id: 'lobes',
		title: 'The lobes',
		text: 'Each hemisphere is divided by its deepest grooves into four lobes, and although every thought uses many parts of the brain at once, each lobe is where certain work is done, which is known from what people lose when one is damaged and from where the blood flows when they do a task in a scanner, and the buttons below colour each in turn.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), s = stage( { euler: [ 0.25, - 1.1, 0.05 ] } ), middle = new Vector3( 0, 4, 0 );
			let keep = null;
			const model = brainModel( { parts: [ ...CORTEX, ...STEM, 'cerebellum' ], ready: () => fig.invalidate() } );
			s.root.add( model.root );
			model.ready.then( () => {

				keep = keeper( model.root, middle );
				fig.invalidate();

			} );
			const view = { width: 0, height: 0 };
			const fig = new Figure( container, {
				aspect: wide( 1.5, 0.95 ),
				control: s.control,
				label: 'A brain with one of its lobes coloured at a time, with what that lobe does written below',
				params: { lobe: 0 },
				draw( f, ctx ) {

					if ( ! keep ) return;
					const [ key, color ] = LOBES[ f.params.lobe ];
					for ( const k of CORTEX ) {

						const m = model.meshes[ k ];
						if ( m ) m.material.uniforms.color.value.set( GROUP[ key ].includes( k ) ? mix( PARTS[ k ].color, color, 0.75 ) : PARTS[ k ].color );

					}

					view.width = f.width;
					view.height = f.height * ( narrow() ? 0.68 : 0.8 );
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					const size = labelSize( 18 );
					label( ctx, LOBES[ f.params.lobe ][ 2 ], 12, size, { color, size, align: 'left' } );
					wrap( ctx, LOBES[ f.params.lobe ][ 3 ], f.width / 2, view.height + labelSize( 16 ) * 0.9, f.width * 0.92, P.text );

				}
			} );
			fig.segmented( seg, 'lobe', [ 'Frontal', 'Motor', 'Parietal', 'Temporal', 'Occipital' ], { label: 'Lobe' } );
			return fig;

		}
	},
	{
		id: 'slice',
		title: 'Cut through',
		text: 'A scanner looks at the brain one slice at a time, and a cut shows that the cortex is only a thin rind of <span class="naz-c4">grey matter</span>, which is where the bodies of the neurons are, wrapped round a core of <span class="naz-c0">white matter</span>, which is made of the long fibres that wire distant parts of the cortex to each other and to the parts below, pale because each fibre is wrapped in fat, and the slider moves the cut from the front of the brain to the back, through the deep parts on the way.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 0.75, 0.04 ] } ), middle = new Vector3( 0, 4, 0 );
			const section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ) } );
			let keep = null, size = null;
			const keys = [ ...CORTEX, 'white', 'callosum', 'thalamus', 'striatum', 'hippocampus', 'amygdala', 'hypothalamus', 'cerebellum', ...STEM ];
			const model = brainModel( { parts: keys } );
			s.root.add( model.root );
			model.ready.then( () => loadBrain() ).then( ( brain ) => {

				size = brain.size;
				for ( const key of keys ) {

					const m = model.meshes[ key ];
					if ( key === 'white' || key === 'callosum' ) m.material.uniforms.color.value.set( '#F7F1E6' );
					if ( CORTEX.includes( key ) ) m.material.uniforms.color.value.set( '#C9A9A2' );
					section.add( m, { angle: CORTEX.includes( key ) ? 45 : - 45, spacing: 1.6, contrast: 0.08 } );

				}

				keep = keeper( model.root, middle );
				fig.invalidate();

			} );
			const normals = [ new Vector3( 0, 0, - 1 ), new Vector3( 0, - 1, 0 ), new Vector3( - 1, 0, 0 ) ];
			const fig = new Figure( container, {
				aspect: wide( 1.5, 1 ),
				control: s.control,
				label: 'A brain cut through by a plane that can be moved, showing the grey matter of the cortex as a thin rind around the white matter',
				params: { plane: 0, cut: 0.45 },
				onParam( f, key ) {

					if ( key === 'plane' ) s.control.quaternion.setFromEuler( new Euler( ...VIEWS[ f.params.plane ] ) );

				},
				draw( f, ctx ) {

					if ( ! keep ) return;
					const axis = f.params.plane, reach = size[ [ 2, 1, 0 ][ axis ] ] / 2;
					section.local.normal.copy( normals[ axis ] );
					section.local.constant = ( f.params.cut * 2 - 1 ) * reach * 0.96;
					section.update();
					s.frame( f, keep( f, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					const sz = labelSize( 15 );
					label( ctx, 'grey matter', 12, sz, { color: P.c4, size: sz, align: 'left' } );
					label( ctx, 'white matter', 12, sz * 2.3, { color: '#B89A55', size: sz, align: 'left' } );

				}
			} );
			fig.segmented( seg, 'plane', [ 'Front to back', 'Top to bottom', 'Side to side' ], { label: 'Direction of the cut' } );
			fig.slider( slider, 'cut', { label: 'Where to cut', color: P.c4, format: ( v ) => `${ Math.round( v * 100 ) }% of the way` } );
			return fig;

		}
	},
	{
		id: 'inside',
		title: 'The parts inside',
		text: 'Looking through the cortex shows the parts deep inside that the rest of this article sets to work, the <span class="naz-c3">thalamus</span> that passes on what the senses report, the <span class="naz-c5">amygdala</span> that raises the alarm, the <span class="naz-c0">hippocampus</span> that stores what happened and the <span class="naz-c2">hypothalamus</span> that turns the body to act, and the slider fades the cortex away to show them in their measured places.',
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
				label: 'A human brain seen from the left, with a slider that fades its outer layer to show the parts inside',
				params: { inside: 0.8 },
				draw( f, ctx ) {

					if ( ! keep ) return;
					const t = f.params.inside, m = model.meshes;
					for ( const key of CORTEX ) opacity( m[ key ], 1 - 0.86 * t );
					opacity( m.cerebellum, 1 - 0.7 * t );
					m.white.visible = m.callosum.visible = m.striatum.visible = t < 0.02;
					view.width = f.width;
					view.height = f.height;
					s.frame( view, keep( view, 0 ), middle );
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
