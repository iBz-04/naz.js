// Shared set-up for the article's figures: an orthographic stage that a figure can be turned on,
// with or without a whole engine on it.
import { Group, OrthographicCamera, Quaternion, Euler, Scene, Vector3 } from 'naz.js';
import { ArcBall, EngineModel, inkedMesh, place, palette, withAlpha, label, labelSize, line, circle, smoothstep } from 'naz.js/explain';

/** A part in the standard look: flat shading, tinted outline, no cut face of its own. */
export const part = ( geometry, color, options ) => inkedMesh( geometry, Object.assign( { color, cap: 'none' }, options ) );

export const STEEL = '#D2D2D2', DARK = '#6A6A6A', IRON = '#C9CDD2';

/**
 * A scene with a root group, an orthographic camera and an arcball.
 *
 * @param {Object} [o]
 * @param {Array<number>} [o.euler] - Starting orientation.
 * @param {boolean} [o.drag=true] - Pass false for a fixed view.
 * @return {{scene: Scene, root: Group, camera: OrthographicCamera, control: ArcBall, frame: Function}}
 *     Call `frame( fig, half, centre )` at the top of draw: it sizes the camera so that `half`
 *     model units reach from the middle to the top, turns the root and holds `centre` in the middle.
 */
export function stage( { euler = [ 0.3, - 0.6, 0 ], drag = true } = {} ) {

	const scene = new Scene(), root = new Group();
	scene.add( root );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const start = new Quaternion().setFromEuler( new Euler( ...euler ) );
	const control = drag ? new ArcBall( { quaternion: start } ) : null;
	const v = new Vector3();

	function frame( f, half, centre = null, quaternion = control ? control.quaternion : start ) {

		const aspect = f.width / f.height;
		camera.left = - half * aspect;
		camera.right = half * aspect;
		camera.top = half;
		camera.bottom = - half;
		camera.updateProjectionMatrix();
		root.quaternion.copy( quaternion );
		root.position.set( 0, 0, 0 );
		root.updateMatrixWorld( true );
		if ( centre ) root.position.copy( root.localToWorld( v.copy( centre ) ) ).negate();
		root.updateMatrixWorld( true );

	}

	return { scene, root, camera, control, frame, start };

}

/**
 * A stage with an `EngineModel` on it. `frame( fig )` sizes the camera to the engine and
 * places it; call `engine.pose` before it and `fig.renderScene( scene, camera )` after.
 *
 * @param {Object} [options] - EngineModel options.
 * @param {Object} [view] - `euler`, `drag`, `half` (defaults to the engine's extent) and `centre`.
 * @return {{engine: EngineModel, scene: Scene, camera: OrthographicCamera, control: ArcBall, frame: Function}}
 */
export function engineStage( options = {}, view = {} ) {

	const s = stage( view ), engine = new EngineModel( options );
	s.root.add( engine.root );
	const centre = view.centre ? new Vector3( ...view.centre ) : engine.centre;

	function frame( f, half = view.half || engine.extent ) {

		s.frame( f, half, centre );
		engine.update();

	}

	return { engine, scene: s.scene, root: s.root, camera: s.camera, control: s.control, frame };

}

/** A slider that scrubs the crank through one four-stroke cycle and follows it while the figure plays. */
export function cycleSlider( fig, element, color ) {

	fig.angleSlider = fig.slider( element, 'angle', {
		label: 'Crank angle',
		value: 0,
		map: ( t ) => t * Math.PI * 4,
		unmap: ( a ) => a / ( Math.PI * 4 ),
		format: ( t ) => `${ Math.round( t * 720 ) } degrees`,
		color
	} );
	return fig.angleSlider;

}

/** Advances a playing figure's crank angle; use as the body of `update`. */
export function turn( f, dt, speed = 2 ) {

	f.params.angle = ( f.params.angle + dt * speed ) % ( Math.PI * 4 );
	if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 4 ), true );

}

export { place };

/**
 * A label joined to the point it names by a thin leader with a dot on the point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - The point named.
 * @param {number} y
 * @param {number} lx - Where the leader ends and the text starts.
 * @param {number} ly
 * @param {string} color
 * @param {number} [alpha=1]
 */
export function callout( ctx, text, x, y, lx, ly, color, alpha = 1 ) {

	if ( alpha <= 0 ) return;
	const P = palette(), left = lx < x;
	ctx.save();
	ctx.globalAlpha *= alpha;
	line( ctx, x, y, lx, ly, withAlpha( P.ink, 0.5 ), 1 );
	circle( ctx, x, y, 2.4, P.ink );
	ctx.restore();
	label( ctx, text, lx + ( left ? - 6 : 6 ), ly, { color, size: labelSize( 16 ), align: left ? 'right' : 'left', alpha } );

}

/**
 * Writes the caption of the step a slider is on at the foot of a figure, each fading into the next.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<Array>} steps - [ from, to, text ] for each step, as positions of the slider.
 * @param {number} t - Where the slider is, 0 to 1.
 * @param {string} color
 */
export function caption( f, ctx, steps, t, color ) {

	const size = labelSize( 18 );
	for ( const [ from, to, text ] of steps ) {

		const fade = Math.min( smoothstep( from, from + 0.03, t ), 1 - smoothstep( to - 0.03, to, t ) ); // one is gone before the next appears
		label( ctx, text, f.width / 2, f.height - size * 1.1, { color, size, alpha: fade } );

	}

}
