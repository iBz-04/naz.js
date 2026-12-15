// Two figures from one engine model: a four-cylinder engine that can be put in its castings and
// cut open, and a single cylinder sliced along its centre line through the four strokes.
import { OrthographicCamera, Quaternion, Euler, Scene, Vector3 } from 'naz.js';
import { Figure, ArcBall, EngineModel, ENGINE, STROKES, palette, label, labelSize, project, fadeWindow } from 'naz.js/explain';

function fit( camera, half, f ) {

	const aspect = f.width / f.height;
	camera.left = - half * aspect;
	camera.right = half * aspect;
	camera.top = half;
	camera.bottom = - half;
	camera.updateProjectionMatrix();

}

function angleSlider( fig, element, color ) {

	return fig.slider( element, 'angle', {
		label: 'Crank angle',
		value: 0,
		map: ( t ) => t * Math.PI * 4,
		unmap: ( a ) => a / ( Math.PI * 4 ),
		format: ( t ) => `${ Math.round( t * 720 ) } degrees`,
		color
	} );

}

/** A four-cylinder engine: bare, inside its block and head, or with those cut across a cylinder or along the crankshaft. */
export function engineFigure( container, angleEl, viewEl ) {

	const engine = new EngineModel( { cylinders: 4 } );
	const scene = new Scene();
	scene.add( engine.root );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.3, 0.85, 0 ) ) } );

	const fig = new Figure( container, {
		aspect: 1,
		animated: true,
		control,
		label: 'A four-cylinder engine: crankshaft, pistons, valves, camshafts and timing belt running together, with its block and head shown, hidden or cut open',
		params: { angle: 0, view: 0 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 2 ) % ( Math.PI * 4 ); // one full four-stroke cycle is two turns
			if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 4 ), true );

		},
		draw( f ) {

			// views: bare mechanism, inside the castings, cut across the front cylinder, cut along the crankshaft
			const view = f.params.view;
			fit( camera, engine.extent, f );
			engine.show( { castings: view > 0, timing: view !== 2 } ); // the timing drive would stand in front of a cut across
			engine.cut( view === 2 ? 'across' : view === 3 ? 'along' : 'none' );
			engine.pose( f.params.angle, f.time ).place( control.quaternion );
			f.renderScene( scene, camera );

		}
	} );

	if ( angleEl ) fig.angleSlider = angleSlider( fig, angleEl, palette().c2 );
	if ( viewEl ) fig.segmented( viewEl, 'view', [ 'Bare', 'In the block', 'Cut across', 'Cut along' ], { label: 'Engine view' } );
	return fig;

}

/**
 * One cylinder cut open along its centre line: the crankcase, barrel and head are sliced by a
 * live section plane while the moving parts inside stay whole, the injector sprays past the
 * open intake valve and the gas above the piston burns on the power stroke.
 */
export function cutawayFigure( container, angleEl, cutEl ) {

	const P = palette();
	const engine = new EngineModel( { cylinders: 1 } );
	const scene = new Scene();
	scene.add( engine.root );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.12, - 0.38, 0 ) ) } );
	const tip = new Vector3();

	const fig = new Figure( container, {
		aspect: 0.9,
		animated: true,
		control,
		label: 'One engine cylinder cut open, showing the piston, valves and gas through the four strokes',
		params: { angle: 0, cut: 1 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 1.6 ) % ( Math.PI * 4 );
			if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 4 ), true );

		},
		draw( f, ctx ) {

			const open = f.params.cut > 0.5;
			fit( camera, engine.extent, f );
			engine.show( { gas: open } );
			engine.cut( open ? 'across' : 'none' );
			engine.pose( f.params.angle, f.time ).place( control.quaternion );
			f.renderScene( scene, camera );

			// overlay: the stroke's name, and the spark just before the power stroke
			const stroke = f.params.angle / Math.PI, s = stroke % 1, size = labelSize( 20 );
			label( ctx, STROKES[ engine.stroke() ], f.width - 16, f.height - size, { color: P.text, size, alpha: Math.min( 1, Math.min( s, 1 - s ) / 0.08 ), align: 'right' } );

			const spark = fadeWindow( stroke, 1.86, 1.97, 0.02 );
			if ( spark > 0 && open ) {

				const p = project( engine.root.localToWorld( tip.set( 0, ENGINE.deck + 13, 0 ) ), camera, f.width, f.height );
				ctx.save();
				ctx.globalAlpha = spark;
				ctx.translate( p.x, p.y );
				ctx.fillStyle = '#FFF6C8';
				ctx.strokeStyle = '#F2A72E';
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				for ( let i = 0; i < 16; i ++ ) {

					const a = i / 16 * Math.PI * 2 + f.params.angle * 7, r = i % 2 ? 4 : 11;
					ctx.lineTo( r * Math.cos( a ), r * Math.sin( a ) );

				}

				ctx.closePath();
				ctx.fill();
				ctx.stroke();
				ctx.restore();

			}

		}
	} );

	if ( angleEl ) fig.angleSlider = angleSlider( fig, angleEl, P.c2 );
	if ( cutEl ) fig.segmented( cutEl, 'cut', [ 'Whole', 'Cut open' ], { label: 'Cylinder view' } );
	return fig;

}
