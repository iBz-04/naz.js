// What the microcontroller chapters share: turning a board to a named view, and labels in two columns.
import { Euler, Quaternion } from 'naz.js';
import { circle, label, labelSize, line, palette, place, smoothstep, withAlpha } from 'naz.js/explain';

/** Orientations that show a board from above, from a corner and from underneath. */
export const VIEWS = {
	corner: new Quaternion().setFromEuler( new Euler( - 0.82, 0.24, 0.3 ) ),
	above: new Quaternion(),
	below: new Quaternion().setFromEuler( new Euler( Math.PI, 0, 0 ) )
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
