// The engine as a whole: the figures that open and close the article.
import { Figure, STROKES, palette, label, labelSize } from 'naz.js/explain';
import { engineStage, cycleSlider, turn } from '../../common.js';

export const figures = [
	{
		id: 'whole',
		title: 'The whole engine',
		text: 'This is the engine the article takes apart, running without its block and head so that every moving part can be seen, and you can drag it to look from any side or use the buttons to put it back inside its castings and cut those open.',
		controls: [ 'slider', 'segmented' ],
		build( container, angleEl, viewEl ) {

			const { engine, scene, camera, control, frame } = engineStage( { cylinders: 4 }, { euler: [ 0.3, 0.85, 0 ] } );
			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				control,
				label: 'A four-cylinder engine running, shown bare, inside its castings or cut open',
				params: { angle: 0, view: 0 },
				update: turn,
				draw( f ) {

					const view = f.params.view;
					engine.show( { castings: view > 0, timing: view !== 2 } );
					engine.cut( view === 2 ? 'across' : view === 3 ? 'along' : 'none' );
					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );

				}
			} );
			cycleSlider( fig, angleEl, palette().c2 );
			fig.segmented( viewEl, 'view', [ 'Bare', 'In the block', 'Cut across', 'Cut along' ], { label: 'Engine view' } );
			return fig;

		}
	},
	{
		id: 'strokes',
		title: 'The four strokes',
		text: 'One cylinder is cut open along its centre line, so that you can follow the intake valve letting air and fuel in, the piston squeezing the mixture, the spark setting it alight and the exhaust valve letting the burnt gas out.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette();
			const { engine, scene, camera, control, frame } = engineStage( { cylinders: 1 }, { euler: [ 0.12, - 0.38, 0 ] } );
			engine.cut( 'across' );
			const fig = new Figure( container, {
				aspect: 0.9,
				animated: true,
				control,
				label: 'One cylinder cut open, running through intake, compression, power and exhaust',
				params: { angle: 0 },
				update: ( f, dt ) => turn( f, dt, 1.6 ),
				draw( f, ctx ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );
					const s = ( f.params.angle / Math.PI ) % 1, size = labelSize( 20 );
					label( ctx, STROKES[ engine.stroke() ], f.width - 16, f.height - size, { color: P.text, size, align: 'right', alpha: Math.min( 1, Math.min( s, 1 - s ) / 0.08 ) } );

				}
			} );
			cycleSlider( fig, angleEl, P.c2 );
			return fig;

		}
	}
];
