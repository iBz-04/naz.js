/**
 * Maps between the wing's own axes (chord from 0 to 1 along x) and the figure. The wind always
 * blows from left to right on the page, so a wing at an angle of attack is drawn turned about
 * the middle of its chord, and the simulation's grid, which is fixed to the wing, turns with it.
 *
 * @param {number} [pivot=0.5] - Where along the chord the wing turns about.
 * @return {Object} Call `frame` once per paint, then `put( x, y )` fills `X`, `Y` (px) and
 *     `lift( X, Y )` fills `x`, `y` (chords).
 */
export function wingView( pivot = 0.5 ) {

	const v = { x0: 0, W: 0, H: 0, scale: 1, cx: 0, cy: 0, ca: 1, sa: 0, X: 0, Y: 0, x: 0, y: 0 };

	/**
	 * @param {number} x0 - Left edge of the pane, px.
	 * @param {number} w - Width of the pane.
	 * @param {number} h - Height of the pane.
	 * @param {number} span - Chords across the pane.
	 * @param {number} cx - Point of the wind's axes held in the middle.
	 * @param {number} cy
	 * @param {number} alpha - Angle of attack, radians.
	 */
	v.frame = ( x0, w, h, span, cx, cy, alpha ) => {

		v.x0 = x0;
		v.W = w;
		v.H = h;
		v.scale = w / span;
		v.cx = cx;
		v.cy = cy;
		v.ca = Math.cos( alpha );
		v.sa = Math.sin( alpha );

	};

	v.put = ( x, y ) => {

		const dx = x - pivot, rx = pivot + dx * v.ca + y * v.sa, ry = - dx * v.sa + y * v.ca;
		v.X = v.x0 + v.W / 2 + ( rx - v.cx ) * v.scale;
		v.Y = v.H / 2 - ( ry - v.cy ) * v.scale;

	};

	v.lift = ( X, Y ) => {

		const rx = v.cx + ( X - v.x0 - v.W / 2 ) / v.scale - pivot, ry = v.cy - ( Y - v.H / 2 ) / v.scale;
		v.x = pivot + rx * v.ca - ry * v.sa;
		v.y = rx * v.sa + ry * v.ca;

	};

	/** Sets an orthographic camera and the group that holds the grid's mesh to the same view. */
	v.aim = ( camera, group ) => {

		const hw = v.W / 2 / v.scale, hh = v.H / 2 / v.scale;
		camera.left = v.cx - hw;
		camera.right = v.cx + hw;
		camera.top = v.cy + hh;
		camera.bottom = v.cy - hh;
		camera.updateProjectionMatrix();
		group.position.set( pivot, 0, 0 );
		group.rotation.z = - Math.atan2( v.sa, v.ca );
		group.children[ 0 ].position.set( - pivot, 0, 0 );

	};

	return v;

}
