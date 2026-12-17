// The package: the processor as it comes out of its box, taken apart, and cut across.
import { Vector3 } from 'naz.js';
import { Figure, Section, palette, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { VIEWS, columns, keeper, shape, turner } from '../microcontrollers/shared.js';
import { PACKAGE, SILICON, processorModel } from './model.js';

// how far each layer is lifted when the processor is taken apart
const LIFT = { lid: 30, paste: 17, silicon: 9, sealant: 3 };

export const figures = [
	{
		id: 'cpu-whole',
		title: 'The whole processor',
		text: 'What you hold when you hold a processor is a metal lid on a small green board, 37.5 millimetres on each side and about 4.4 millimetres thick, with one corner marked in gold and a notch in each side so that it can be dropped into its socket only the right way round.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const s = stage(), cpu = processorModel(), middle = new Vector3( 0, 0, 1.5 ), turn = turner( s.control ), views = [ VIEWS.corner, VIEWS.above, VIEWS.under ];
			s.control.quaternion.copy( VIEWS.corner );
			s.root.add( cpu.root );
			const keep = keeper( cpu.root );
			const fig = new Figure( container, {
				aspect: shape( 1.35 ),
				animated: true,
				control: s.control,
				label: 'A desktop processor with its metal lid, which can be turned over to show its contacts',
				params: { view: 0 },
				onParam( f, key, value ) {

					if ( f.playing ) turn.to( views[ value ] );
					else s.control.setQuaternion( views[ value ] );

				},
				update: ( f, dt ) => turn.step( dt ),
				draw( f ) {

					s.frame( f, keep( f, s.control.quaternion, middle, 22 ), middle );
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'From a corner', 'From above', 'From below' ], { label: 'Where the processor is seen from' } );
			return fig;

		}
	},
	{
		id: 'cpu-apart',
		title: 'Under the lid',
		text: 'The lid is copper plated with nickel and does nothing but spread heat, and under it lies the part that computes, a bare piece of silicon 21.8 millimetres long and 8.1 wide, which shows you its blank back because it is soldered to the board face down, with a thin layer of paste between it and the lid to carry the heat across.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 1.12, 0.06, 0.4 ] } ), cpu = processorModel(), middle = new Vector3(), keep = keeper( cpu.root );
			s.root.add( cpu.root );
			const rest = { silicon: cpu.silicon.root.position.z }, set = ( t ) => {

				cpu.lid.position.z = LIFT.lid * t;
				cpu.paste.position.z = LIFT.paste * t;
				cpu.silicon.root.position.z = rest.silicon + LIFT.silicon * t;
				cpu.sealant.position.z = LIFT.sealant * t;

			};

			set( 1 );
			const apart = keeper( cpu.root ).box;
			const names = columns( [
				[ 'lid', cpu.lid, 8, - 6, PACKAGE.height ], [ 'thermal paste', cpu.paste, 2.5, 4, PACKAGE.ceiling ], [ 'silicon', cpu.silicon.root, 2, - 6, 0, P.c5 ],
				[ 'sealant', cpu.sealant, - 14, - 9, PACKAGE.rim[ 0 ] ], [ 'board', cpu.substrate, 17.6, - 10, PACKAGE.substrate ], [ 'capacitors', cpu.substrate, - 7.63, - 2, 1.5 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.1 ),
				control: s.control,
				label: 'A processor taken apart into its lid, thermal paste, silicon, sealant and board',
				params: { t: 0.8 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					set( t );
					middle.set( 0, 0, 1.5 + 14 * t );
					s.frame( f, keep( f, s.control.quaternion, middle, 22, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.25, 0.6, f.params.t ) );

				}
			} );
			fig.slider( slider, 't', { label: 'How far the processor is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'cpu-cut',
		title: 'Cut across',
		text: 'A cut through the middle shows how little of the height is the silicon, which is drawn here 0.78 millimetres thick because that is how thick the discs it is cut from are made, and while the height of the whole, the thickness of the lid and that of the board are published or measured, the paste, the solder and the glue simply fill what is left between them.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 1.42, 0, 0 ] } ), cpu = processorModel(), section = new Section( s.root, { normal: new Vector3( 0, 1, 0 ) } ), middle = new Vector3( SILICON[ 0 ], 0, 2 );
			s.root.add( cpu.root );
			const keep = keeper( cpu.root );
			const cut = [[ cpu.lid, 45 ], [ cpu.substrate, - 45 ], [ cpu.silicon.root, 45 ], [ cpu.paste, - 45 ], [ cpu.sealant, 30 ]];
			for ( const [ group, angle ] of cut ) group.traverse( ( o ) => {

				if ( ! o.material || o.userData.sliced ) return;
				if ( o.userData.ink ) {

					o.traverse( ( child ) => child.userData.sliced = true );
					section.add( o, { angle, spacing: 0.5 } );

				} else {

					o.material.clippingPlanes = [ section.plane ];
					o.material.clipping = true;

				}

			} );
			const names = columns( [
				[ 'lid', s.root, 6, 0, 3.3 ], [ 'thermal paste', s.root, 1.5, 0, 2.07 ], [ 'silicon', s.root, - 2, 0, 1.65, P.c5 ], [ 'board', s.root, - 9, 0, 0.6 ], [ 'sealant', s.root, 14, 0, 1.32 ], [ 'empty space', s.root, - 11, 0, 1.7 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 2.1 ),
				control: s.control,
				label: 'A processor cut across its middle, showing the lid, the paste, the silicon and the board',
				params: { zoom: 0 },
				draw( f, ctx ) {

					s.frame( f, keep( f, s.control.quaternion, middle, 0 ) * Math.pow( 0.3, f.params.zoom ), middle );
					section.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, 1 );

				}
			} );
			fig.slider( slider, 'zoom', { label: 'How close the view is', color: P.c3 } );
			return fig;

		}
	}
];
