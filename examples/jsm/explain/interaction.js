/**
 * Direct-manipulation controllers for figures: an arcball for free rotation,
 * a two-axis orbit for turntable views, and draggable handles.
 *
 * Controllers receive figure-local CSS pixel coordinates and timestamps in ms;
 * the Figure routes pointer events to them. Inertia decays exponentially with a
 * time constant, so the feel is identical at 60 Hz and 120 Hz.
 *
 * @module explain/interaction
 */

import { Quaternion, Vector3 } from 'naz.js';
import { clamp, decay } from './math.js';

const _va = new Vector3(), _vb = new Vector3(), _axis = new Vector3();
const _q = new Quaternion();

/** Free rotation by dragging a virtual trackball (Shoemake sphere blended into a Holroyd hyperbola). */
export class ArcBall {

	/**
	 * @param {Object} [options]
	 * @param {Quaternion} [options.quaternion] - Initial orientation.
	 * @param {number} [options.radius=0.65] - Ball radius as a fraction of min(width, height).
	 * @param {number} [options.tau=200] - Inertia time constant in ms; 0 disables inertia.
	 */
	constructor( { quaternion = new Quaternion(), radius = 0.65, tau = 200 } = {} ) {

		this.quaternion = quaternion.clone();
		this.radius = radius;
		this.tau = tau;
		this.onChange = null;

		this._width = 1;
		this._height = 1;
		this._last = new Vector3();
		this._lastTime = 0;
		this._axis = new Vector3( 0, 1, 0 );
		this._rate = 0; // rad / ms
		this.dragging = false;

	}

	get moving() {

		return ! this.dragging && this._rate > 1e-5;

	}

	/**
	 * @param {Quaternion} q
	 */
	setQuaternion( q ) {

		this.quaternion.copy( q );
		this._rate = 0;
		if ( this.onChange ) this.onChange();

	}

	_project( x, y, out ) {

		const r = this.radius * Math.min( this._width, this._height );
		const nx = ( x - this._width / 2 ) / r;
		const ny = - ( y - this._height / 2 ) / r;
		const d2 = nx * nx + ny * ny;
		const z = d2 <= 0.5 ? Math.sqrt( 1 - d2 ) : 0.5 / Math.sqrt( d2 );
		return out.set( nx, ny, z ).normalize();

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} t
	 * @param {number} width
	 * @param {number} height
	 */
	begin( x, y, t, width, height ) {

		this._width = width;
		this._height = height;
		this._project( x, y, this._last );
		this._lastTime = t;
		this._rate = 0;
		this.dragging = true;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} t
	 */
	drag( x, y, t ) {

		this._project( x, y, _vb );
		_va.copy( this._last );
		const angle = Math.acos( clamp( _va.dot( _vb ), - 1, 1 ) );
		if ( angle < 1e-7 ) return;

		_axis.crossVectors( _va, _vb ).normalize();
		_q.setFromAxisAngle( _axis, angle );
		this.quaternion.premultiply( _q ).normalize();

		const dt = Math.max( t - this._lastTime, 1 );
		const rate = angle / dt;
		// smooth the measured velocity so one jittery event does not decide the throw
		this._rate = this._rate * 0.5 + rate * 0.5;
		this._axis.copy( _axis );

		this._last.copy( _vb );
		this._lastTime = t;
		if ( this.onChange ) this.onChange();

	}

	/**
	 * @param {number} t
	 */
	end( t ) {

		this.dragging = false;
		if ( this.tau <= 0 || t - this._lastTime > 50 ) this._rate = 0; // finger rested before release: no throw

	}

	/**
	 * Advances inertia by `dt` ms. Returns true if the orientation changed.
	 *
	 * @param {number} dt
	 */
	update( dt ) {

		if ( ! this.moving ) return false;
		const k = decay( dt, this.tau );
		const angle = this._rate * this.tau * ( 1 - k ); // exact integral of an exponentially decaying rate
		this._rate *= k;
		_q.setFromAxisAngle( this._axis, angle );
		this.quaternion.premultiply( _q ).normalize();
		if ( this.onChange ) this.onChange();
		return true;

	}

}

/** Turntable rotation: yaw around the up axis, then pitch around the screen's horizontal axis. */
export class Orbit {

	/**
	 * @param {Object} [options]
	 * @param {number} [options.yaw=0]
	 * @param {number} [options.pitch=0]
	 * @param {Array<number>} [options.pitchLimits=[-PI/2, PI/2]]
	 * @param {Array<number>} [options.yawLimits] - Omit for unlimited yaw.
	 * @param {string} [options.up='y'] - 'y' or 'z'.
	 * @param {number} [options.speed=1] - Radians per figure width... scaled by 2.
	 * @param {number} [options.tau=200]
	 * @param {boolean} [options.invert=false] - Drag moves the camera instead of the object (sky views).
	 */
	constructor( { yaw = 0, pitch = 0, pitchLimits = [ - Math.PI / 2, Math.PI / 2 ], yawLimits = null, up = 'y', speed = 1, tau = 200, invert = false } = {} ) {

		this.yaw = yaw;
		this.pitch = pitch;
		this.pitchLimits = pitchLimits;
		this.yawLimits = yawLimits;
		this.up = up === 'z' ? new Vector3( 0, 0, 1 ) : new Vector3( 0, 1, 0 );
		this.speed = speed;
		this.tau = tau;
		this.sign = invert ? - 1 : 1;
		this.quaternion = new Quaternion();
		this.onChange = null;
		this.dragging = false;

		this._width = 1;
		this._height = 1;
		this._lx = 0;
		this._ly = 0;
		this._lastTime = 0;
		this._vy = 0;
		this._vp = 0; // rad / ms
		this._apply();

	}

	get moving() {

		return ! this.dragging && ( Math.abs( this._vy ) > 1e-6 || Math.abs( this._vp ) > 1e-6 );

	}

	/**
	 * @param {number} [yaw]
	 * @param {number} [pitch]
	 */
	setAngles( yaw, pitch ) {

		if ( yaw !== undefined ) this.yaw = yaw;
		if ( pitch !== undefined ) this.pitch = pitch;
		this._vy = this._vp = 0;
		this._apply();

	}

	_apply() {

		this.pitch = clamp( this.pitch, this.pitchLimits[ 0 ], this.pitchLimits[ 1 ] );
		if ( this.yawLimits ) this.yaw = clamp( this.yaw, this.yawLimits[ 0 ], this.yawLimits[ 1 ] );
		const qYaw = new Quaternion().setFromAxisAngle( this.up, this.yaw );
		_q.setFromAxisAngle( _axis.set( 1, 0, 0 ), this.pitch );
		this.quaternion.copy( _q ).multiply( qYaw );
		if ( this.onChange ) this.onChange();

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} t
	 * @param {number} width
	 * @param {number} height
	 */
	begin( x, y, t, width, height ) {

		this._width = width;
		this._height = height;
		this._lx = x;
		this._ly = y;
		this._lastTime = t;
		this._vy = this._vp = 0;
		this.dragging = true;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} t
	 */
	drag( x, y, t ) {

		const s = 2 * this.speed * this.sign;
		const dyaw = ( x - this._lx ) / this._width * s;
		const dpitch = ( y - this._ly ) / this._height * s;
		this.yaw += dyaw;
		this.pitch += dpitch;

		const dt = Math.max( t - this._lastTime, 1 );
		this._vy = this._vy * 0.5 + 0.5 * dyaw / dt;
		this._vp = this._vp * 0.5 + 0.5 * dpitch / dt;

		this._lx = x;
		this._ly = y;
		this._lastTime = t;
		this._apply();

	}

	/**
	 * @param {number} t
	 */
	end( t ) {

		this.dragging = false;
		if ( this.tau <= 0 || t - this._lastTime > 50 ) this._vy = this._vp = 0;

	}

	/**
	 * @param {number} dt
	 */
	update( dt ) {

		if ( ! this.moving ) return false;
		const k = decay( dt, this.tau );
		const f = this.tau * ( 1 - k );
		this.yaw += this._vy * f;
		this.pitch += this._vp * f;
		this._vy *= k;
		this._vp *= k;
		const p = this.pitch;
		this._apply();
		if ( this.pitch !== p ) this._vp = 0; // hit a limit
		return true;

	}

}

/**
 * A draggable point. Position is stored normalised by the figure's width
 * (x in [0, 1], y in [0, height / width]) so it survives resizes.
 */
export class Handle {

	/**
	 * @param {Object} options
	 * @param {number} options.x
	 * @param {number} options.y
	 * @param {number} [options.radius=22] - Hit radius in CSS px (44 px target, per touch guidelines).
	 * @param {function(Object, Object):Object} [options.limit] - (point, figure) => constrained point.
	 * @param {function(Handle, {x: number, y: number}):void} [options.onDrag] - Receives the handle and its previous position.
	 */
	constructor( { x, y, radius = 22, limit = null, onDrag = null } ) {

		this.x = x;
		this.y = y;
		this.radius = radius;
		this.limit = limit;
		this.onDrag = onDrag;
		this.enabled = true;
		this.hover = false;
		this.active = false;

	}

	/**
	 * Position in figure CSS pixels.
	 *
	 * @param {{width: number}} figure
	 * @param {{x: number, y: number}} [out] - Receives the result; give one to create nothing per call.
	 * @return {{x: number, y: number}}
	 */
	px( figure, out = { x: 0, y: 0 } ) {

		out.x = this.x * figure.width;
		out.y = this.y * figure.width;
		return out;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {Figure} figure
	 */
	hit( x, y, figure ) {

		if ( ! this.enabled ) return false;
		const dx = x - this.x * figure.width, dy = y - this.y * figure.width;
		return dx * dx + dy * dy <= this.radius * this.radius;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {Figure} figure
	 */
	moveTo( x, y, figure ) {

		let p = { x: x / figure.width, y: y / figure.width };
		if ( this.limit ) p = this.limit( p, figure );
		else {

			const m = this.radius / figure.width;
			p.x = clamp( p.x, m, 1 - m );
			p.y = clamp( p.y, m, figure.height / figure.width - m );

		}

		const prev = { x: this.x, y: this.y };
		this.x = p.x;
		this.y = p.y;
		if ( this.onDrag ) this.onDrag( this, prev );

	}

}
