// What the microcontroller chapters share: the figure of a whole board, the figure that takes one apart, and their labels.
import { Box3, Euler, Quaternion, Vector3 } from 'naz.js';
import { BoardModel, Figure, circle, label, labelSize, line, palette, place, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';

/** Orientations that show a board from above, from a corner, and from underneath with its long or its short edge kept in place. */
export const VIEWS = {
	corner: new Quaternion().setFromEuler( new Euler( - 0.82, 0.24, 0.3 ) ),
	above: new Quaternion(),
	below: new Quaternion().setFromEuler( new Euler( Math.PI, 0, 0 ) ),
	under: new Quaternion().setFromEuler( new Euler( 0, Math.PI, 0 ) )
};

/**
 * Turns a figure's arcball towards a view over about half a second, and leaves it alone once it is there.
 *
 * @param {ArcBall} control
 * @return {{to: Function, step: Function}} `to( quaternion )` starts a turn and `step( dt )` carries it on.
 */
export function turner( control ) {

	const from = new Quaternion(), target = new Quaternion();
	let t = 1;
	return {
		to( quaternion ) {

			from.copy( control.quaternion );
			target.copy( quaternion );
			t = 0;

		},
		step( dt ) {

			if ( t >= 1 || control.dragging ) {

				t = 1;
				return;

			}

			t = Math.min( 1, t + dt / 0.7 );
			control.quaternion.slerpQuaternions( from, target, smoothstep( 0, 1, t ) );

		}
	};

}

/**
 * Names points of a 3D scene in two columns at the sides of the figure, each joined to its point by a thin line. The
 * labels keep to the order their points have from top to bottom, so that the lines never cross.
 *
 * @param {Array<Array>} names - [ text, object, x, y, z, colour ] of each point, in the object's own coordinates.
 * @param {number} [split=0.5] - Points left of this fraction of the figure's width are named on the left.
 * @return {Function} `draw( f, ctx, camera, alpha )`.
 */
export function columns( names, split = 0.5 ) {

	const items = names.map( ( [ text, object, x, y, z, color ] ) => ( { text, object, x, y, z, color, at: { x: 0, y: 0, z: 0, visible: false }, ly: 0 } ) );
	const left = [], right = [], byHeight = ( a, b ) => a.at.y - b.at.y;
	return ( f, ctx, camera, alpha = 1 ) => {

		if ( alpha <= 0 ) return;
		const P = palette(), size = labelSize( 15 ), gap = size * 1.5;
		for ( const item of items ) place( f, item.object, camera, item.x, item.y, item.z, item.at );
		left.length = right.length = 0;
		for ( const item of items ) ( item.at.x < f.width * split ? left : right ).push( item );
		for ( const side of [ left, right ] ) {

			side.sort( byHeight );
			const last = side.length - 1, low = f.height - gap * 0.8;
			for ( let i = 0; i <= last; i ++ ) side[ i ].ly = Math.max( side[ i ].at.y, i > 0 ? side[ i - 1 ].ly + gap : gap * 0.8 );
			for ( let i = last; i >= 0; i -- ) side[ i ].ly = Math.min( side[ i ].ly, i < last ? side[ i + 1 ].ly - gap : low );
			for ( const { text, color, at, ly } of side ) {

				ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
				const w = ctx.measureText( text ).width + 10, lx = side === left ? w : f.width - w;
				ctx.save();
				ctx.globalAlpha *= alpha;
				line( ctx, at.x, at.y, lx, ly, withAlpha( P.ink, 0.45 ), 1 );
				circle( ctx, at.x, at.y, 2.2, P.ink );
				ctx.restore();
				label( ctx, text, side === left ? 4 : f.width - 4, ly, { color: color || P.text, size, align: side === left ? 'left' : 'right', alpha } );

			}

		}

	};

}

/** The shape of a figure: on a phone it is nearly square, which leaves a long board the room to turn. */
export const shape = ( aspect ) => window.innerWidth < 600 ? Math.min( aspect, 1 ) : aspect;

const _corner = new Vector3();

/**
 * Keeps a whole model in view however it is turned. Call the result in `draw` for the height to frame: it stays at
 * `rest` while everything fits, and grows just enough to hold the model when a turn would carry part of it outside.
 *
 * @param {Object3D} object - Measured as it is now, before it is turned.
 * @return {Function} `half( f, quaternion, centre, rest, other, t )`, where the last two, if given, are the box of the
 *     model in another state and how far it has gone towards it.
 */
export function keeper( object ) {

	const box = new Box3().setFromObject( object ), margin = 1.05;
	const half = ( f, quaternion, centre, rest, other = box, t = 0 ) => {

		const aspect = f.width / f.height;
		let need = 0;
		for ( let i = 0; i < 8; i ++ ) {

			const a = i & 1 ? 'max' : 'min', b = i & 2 ? 'max' : 'min', c = i & 4 ? 'max' : 'min';
			_corner.set( box[ a ].x + ( other[ a ].x - box[ a ].x ) * t, box[ b ].y + ( other[ b ].y - box[ b ].y ) * t, box[ c ].z + ( other[ c ].z - box[ c ].z ) * t );
			_corner.sub( centre ).applyQuaternion( quaternion );
			need = Math.max( need, Math.abs( _corner.x ) / aspect, Math.abs( _corner.y ) );

		}

		return Math.max( rest, need * margin );

	};

	half.box = box;
	return half;

}

/**
 * A board running, which can be dragged or turned to one of three views.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} viewEl - Where the choice of views goes.
 * @param {Object} o
 * @param {Object} o.layout
 * @param {Object} [o.options] - For the `BoardModel`.
 * @param {Array<Array>} [o.lights] - [ part, colour, seconds on and off, or 0 if it stays lit ] of each light.
 * @param {number} o.half - How much of the scene fits between the middle and the top, in millimetres.
 * @param {Array<number>} o.centre
 * @param {number} o.aspect
 * @param {string} o.label
 * @return {Figure}
 */
export function boardFigure( container, viewEl, { layout, options = {}, lights = [], half, centre, aspect, label: description } ) {

	const s = stage(), board = new BoardModel( layout, Object.assign( { separate: lights.map( ( l ) => l[ 0 ] ) }, options ) ), middle = new Vector3( ...centre ), turn = turner( s.control );
	const keep = keeper( board.root );
	const views = [ VIEWS.corner, VIEWS.above, VIEWS.below ];
	s.control.quaternion.copy( VIEWS.corner );
	s.root.add( board.root );
	const fig = new Figure( container, {
		aspect: shape( aspect ),
		animated: true,
		control: s.control,
		label: description,
		params: { view: 0 },
		onParam( f, key, value ) {

			if ( f.playing ) turn.to( views[ value ] );
			else s.control.setQuaternion( views[ value ] );

		},
		update: ( f, dt ) => turn.step( dt ),
		draw( f ) {

			for ( const [ part, color, period ] of lights ) board.light( part, period === 0 || f.time % ( 2 * period ) < period ? 1 : 0, color );
			s.frame( f, keep( f, s.control.quaternion, middle, half ), middle );
			f.renderScene( s.scene, s.camera );

		}
	} );
	fig.segmented( viewEl, 'view', [ 'From a corner', 'From above', 'From below' ], { label: 'Where the board is seen from' } );
	return fig;

}

/**
 * A board whose parts are lifted off it with a slider and named.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} sliderEl
 * @param {Object} o
 * @param {Object} o.layout
 * @param {Object} [o.options] - For the `BoardModel`.
 * @param {Array<Array>} o.parts - [ part, height it is lifted to, name or null, [ x, y, z ] its name leads to, colour ].
 * @param {Array<number>} o.euler
 * @param {number} o.half
 * @param {Array<number>} o.centre - The third number is how far the middle of the view rises with the parts.
 * @param {number} o.aspect
 * @param {number} [o.split=0.5] - See `columns`.
 * @param {string} o.label
 * @return {Figure}
 */
export function partsFigure( container, sliderEl, { layout, options = {}, parts, euler, half, centre, aspect, split = 0.5, label: description } ) {

	const s = stage( { euler } ), board = new BoardModel( layout, Object.assign( { separate: parts.map( ( p ) => p[ 0 ] ) }, options ) ), middle = new Vector3();
	s.root.add( board.root );
	const keep = keeper( board.root );
	for ( const [ part, height ] of parts ) board.lift( part, height );
	const apart = new Box3().setFromObject( board.root );
	const names = columns( parts.filter( ( p ) => p[ 2 ] ).map( ( [ part, , text, at, color ] ) => [ text, board.parts.get( part ), ...at, color ] ), split );
	const fig = new Figure( container, {
		aspect: shape( aspect ),
		control: s.control,
		label: description,
		params: { t: 0.75 },
		draw( f, ctx ) {

			const t = smoothstep( 0, 1, f.params.t );
			for ( let i = 0; i < parts.length; i ++ ) board.lift( parts[ i ][ 0 ], parts[ i ][ 1 ] * t );
			middle.set( centre[ 0 ], centre[ 1 ], centre[ 2 ] * t );
			s.frame( f, keep( f, s.control.quaternion, middle, half, apart, t ), middle );
			f.renderScene( s.scene, s.camera );
			names( f, ctx, s.camera, smoothstep( 0.15, 0.5, f.params.t ) );

		}
	} );
	fig.slider( sliderEl, 't', { label: 'How far the board is taken apart', color: palette().c3 } );
	return fig;

}
