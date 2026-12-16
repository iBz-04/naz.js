import { getStage } from './Stage.js';
import { FixedStepper } from './math.js';
import { Slider, SegmentedControl, iconButton, setIcon } from './controls.js';

/**
 * One interactive figure in an article: a 2D canvas inside `container`, painted on
 * demand by `draw`, with optional 3D content rendered through the page's shared stage.
 *
 * Coordinates handed to `draw` and to controllers are CSS pixels relative to the
 * figure's top-left corner; the 2D context is pre-scaled for the device pixel ratio.
 *
 * @example
 * const fig = new Figure( document.getElementById( 'pendulum' ), {
 *     aspect: 3 / 2,
 *     animated: true,
 *     params: { length: 0.5 },
 *     update( fig, dt ) { ... },
 *     draw( fig, ctx ) { ... }
 * } );
 * fig.slider( document.getElementById( 'pendulum_sl0' ), 'length' );
 */
export class Figure {

	/**
	 * @param {HTMLElement} container
	 * @param {Object} options
	 * @param {number} [options.aspect] - Width / height. Omit to size from CSS.
	 * @param {boolean} [options.animated=false] - Adds a play/pause button; `update`/`step` run while playing.
	 * @param {boolean} [options.autoplay=true] - Start playing (ignored under prefers-reduced-motion).
	 * @param {boolean} [options.exclusive=false] - Expensive simulation: runs only while it is the most visible exclusive figure.
	 * @param {boolean} [options.simulated=false] - Runs without a play button and sleeps once `settled` reports true; any input wakes it.
	 * @param {function(Figure):boolean} [options.settled] - For simulated figures: true when nothing visible is moving.
	 * @param {boolean} [options.resettable=false] - Adds a reset button that calls `reset`.
	 * @param {number} [options.fixedStep] - If set, `step(fig, h)` runs at this fixed step (seconds).
	 * @param {Object} [options.params] - Initial parameter values.
	 * @param {Object} [options.control] - An ArcBall or Orbit receiving drags on empty space.
	 * @param {function(Figure, string, number, number):void} [options.pointer] - Receives 'down' / 'move' / 'up' with CSS-pixel
	 *     coordinates for drags on empty space (when there is no control), e.g. to stir a fluid or pluck a string.
	 * @param {string} [options.label] - Accessible description of the figure.
	 * @param {Stage} [options.stage] - Defaults to the page's shared stage.
	 * @param {function(Figure):void} [options.setup]
	 * @param {function(Figure, number):void} [options.update] - Variable step, seconds.
	 * @param {function(Figure, number):void} [options.step] - Fixed step, seconds.
	 * @param {function(Figure):void} [options.reset]
	 * @param {function(Figure, string, any):void} [options.onParam] - Called with the key and the new value when a parameter changes.
	 * @param {function(Figure):void} [options.resize] - Called when the figure's size changes.
	 * @param {function(Figure, CanvasRenderingContext2D, number):void} options.draw - The last argument is the time in ms.
	 */
	constructor( container, options = {} ) {

		this.container = container;
		this.options = options;
		this.stage = options.stage || getStage();
		this.params = Object.assign( {}, options.params );
		/** @type {Object<string, any>} */
		this.state = {};
		/** @type {Array<Handle>} */
		this.handles = [];
		this.control = options.control || null;
		this.companions = new Set();

		this.animated = !! options.animated;
		this.simulated = !! options.simulated;
		this.sleeping = false;
		this.exclusive = !! options.exclusive;
		this.active = ! this.exclusive;
		this.playing = this.animated && options.autoplay !== false && ! this.stage.reducedMotion;
		this.visible = false;
		this.dirty = true;
		this.time = 0;
		this.width = 0;
		this.height = 0;
		this.pixelRatio = 1;

		this._stepper = options.fixedStep ? new FixedStepper( options.fixedStep ) : null;
		this._drag = null;

		this._buildDom();
		this._bindPointer();

		container.__nazFigure = this;
		this._resizeObserver = new ResizeObserver( () => this._measure() );
		this._resizeObserver.observe( container );
		this._measure();

		if ( typeof document !== 'undefined' && document.fonts && document.fonts.ready ) {

			document.fonts.ready.then( () => this.invalidate() ); // repaint once webfonts arrive, never show fallback-font labels for long

		}

		if ( this.control ) this.control.onChange = () => this.invalidate();
		if ( options.setup ) options.setup( this );

		this.stage.add( this );

	}

	// --- public API

	/**
	 * Requests a repaint on the next frame (also repaints linked figures).
	 *
	 * @param {boolean} [propagate=true]
	 */
	invalidate( propagate = true ) {

		this.dirty = true;
		if ( propagate ) for ( const c of this.companions ) c.invalidate( false );
		this.stage.request();

	}

	/**
	 * Sets a parameter, wakes a sleeping simulation and repaints.
	 *
	 * @param {string} key
	 * @param {any} value
	 */
	set( key, value ) {

		if ( this.params[ key ] === value ) return;
		this.params[ key ] = value;
		if ( this.options.onParam ) this.options.onParam( this, key, value );
		this.wake();

	}

	/** Restarts a simulated figure that went to sleep after settling. */
	wake() {

		this.sleeping = false;
		this.invalidate();

	}

	/**
	 * Repaints `other` whenever this figure repaints, and vice versa.
	 *
	 * @param {Figure} other
	 */
	link( other ) {

		this.companions.add( other );
		other.companions.add( this );

	}

	play() {

		if ( ! this.animated || this.playing ) return;
		this.playing = true;
		this._syncPlayButton();
		this.invalidate();

	}

	pause() {

		if ( ! this.playing ) return;
		this.playing = false;
		this._syncPlayButton();
		this.invalidate();

	}

	toggle() {

		this.playing ? this.pause() : this.play();

	}

	reset() {

		this.time = 0;
		if ( this._stepper ) this._stepper.reset();
		if ( this.options.reset ) this.options.reset( this );
		this.wake();

	}

	/**
	 * @param {Handle} handle
	 * @return {Handle}
	 */
	addHandle( handle ) {

		this.handles.push( handle );
		this.invalidate();
		return handle;

	}

	/**
	 * Creates a Slider in `element` bound to parameter `key`.
	 *
	 * @param {HTMLElement} element
	 * @param {string} key
	 * @param {Object} [opts] - Slider options, plus `map(t) -> value` and `unmap(value) -> t`.
	 * @return {Slider}
	 */
	slider( element, key, opts = {} ) {

		const map = opts.map || ( ( t ) => t );
		const unmap = opts.unmap || ( ( v ) => v );
		const value = key in this.params ? unmap( this.params[ key ] ) : ( opts.value ?? 0.5 );
		return new Slider( element, Object.assign( { label: key }, opts, {
			value,
			onInput: ( t ) => this.set( key, map( t ) )
		} ) );

	}

	/**
	 * Creates a SegmentedControl in `element` bound to parameter `key` (the option index).
	 *
	 * @param {HTMLElement} element
	 * @param {string} key
	 * @param {Array<string>} labels
	 * @param {Object} [opts]
	 * @return {SegmentedControl}
	 */
	segmented( element, key, labels, opts = {} ) {

		return new SegmentedControl( element, labels, Object.assign( { label: key }, opts, {
			index: this.params[ key ] ?? 0,
			onChange: ( i ) => this.set( key, i )
		} ) );

	}

	/**
	 * Renders a 3D scene through the shared stage, filling the figure (or a sub-rectangle
	 * given in CSS px), and composites it under whatever `draw` paints next.
	 *
	 * @param {Scene} scene
	 * @param {Camera} camera
	 * @param {number} [x=0]
	 * @param {number} [y=0]
	 * @param {number} [w=this.width]
	 * @param {number} [h=this.height]
	 */
	renderScene( scene, camera, x = 0, y = 0, w = this.width, h = this.height ) {

		const r = this.pixelRatio;
		const ctx = this.ctx;
		ctx.save();
		ctx.setTransform( 1, 0, 0, 1, 0, 0 );
		this.stage.renderToContext( ctx, scene, camera, Math.round( w * r ), Math.round( h * r ), Math.round( x * r ), Math.round( y * r ) );
		ctx.restore();

	}

	dispose() {

		this.stage.remove( this );
		this._resizeObserver.disconnect();
		this.wrapper.remove();
		delete this.container.__nazFigure;

	}

	// --- stage hooks

	/** @return {boolean} Whether anything in the figure is moving by itself. */
	isRunning() {

		return ( this._simulating() && this.active ) || ( this.control !== null && this.control.moving );

	}

	_simulating() {

		return this.playing || ( this.simulated && ! this.sleeping );

	}

	_wantsFrame() {

		return this.dirty || ( this.control !== null && this.control.moving );

	}

	_setActive( active ) {

		this.active = active;
		this.container.classList.toggle( 'naz-figure--inactive', this.exclusive && ! active );
		this.invalidate( false );

	}

	_advance( dt ) {

		if ( this.control ) this.control.update( dt * 1000 );
		if ( ! ( this._simulating() && this.active ) ) return;

		this.time += dt;
		if ( this._stepper && this.options.step ) this._stepper.advance( dt, ( h ) => this.options.step( this, h ) );
		if ( this.options.update ) this.options.update( this, dt );
		if ( this.simulated && this.options.settled && this._drag === null && this.options.settled( this ) ) this.sleeping = true;

	}

	_paint( time ) {

		this.dirty = false;
		if ( this.width === 0 || this.height === 0 ) return;
		const ctx = this.ctx;
		ctx.setTransform( 1, 0, 0, 1, 0, 0 );
		ctx.clearRect( 0, 0, this.canvas.width, this.canvas.height );
		ctx.setTransform( this.pixelRatio, 0, 0, this.pixelRatio, 0, 0 );
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = 'source-over';
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		if ( this.options.draw ) this.options.draw( this, ctx, time );

	}

	// --- internals

	_buildDom() {

		const c = this.container;
		c.classList.add( 'naz-figure' );
		if ( this.options.aspect ) c.style.aspectRatio = String( this.options.aspect );
		if ( this.options.label ) {

			c.setAttribute( 'role', 'img' );
			c.setAttribute( 'aria-label', this.options.label );

		}

		const wrapper = document.createElement( 'div' );
		wrapper.className = 'naz-figure__surface';
		const canvas = document.createElement( 'canvas' );
		canvas.className = 'naz-figure__canvas';
		wrapper.appendChild( canvas );
		c.appendChild( wrapper );

		this.wrapper = wrapper;
		this.canvas = canvas;
		this.ctx = canvas.getContext( '2d' );

		if ( this.animated ) {

			this._playButton = iconButton( this.playing ? 'pause' : 'play', 'Play or pause', () => this.toggle() );
			this._playButton.classList.add( 'naz-button--bottom-left' );
			wrapper.appendChild( this._playButton );

		}

		if ( this.options.resettable ) {

			const b = iconButton( 'reset', 'Reset', () => this.reset() );
			b.classList.add( 'naz-button--bottom-right' );
			wrapper.appendChild( b );

		}

	}

	_syncPlayButton() {

		if ( this._playButton ) setIcon( this._playButton, this.playing ? 'pause' : 'play' );

	}

	_measure() {

		const w = this.wrapper.clientWidth, h = this.wrapper.clientHeight;
		const r = this.stage.pixelRatio;
		if ( w === this.width && h === this.height && r === this.pixelRatio ) return;
		this.width = w;
		this.height = h;
		this.pixelRatio = r;
		this.canvas.width = Math.round( w * r );
		this.canvas.height = Math.round( h * r );
		if ( this.options.resize ) this.options.resize( this );
		this.invalidate( false );

	}

	_local( e ) {

		const rect = this.canvas.getBoundingClientRect();
		return { x: e.clientX - rect.left, y: e.clientY - rect.top };

	}

	_hitHandle( x, y ) {

		for ( let i = this.handles.length - 1; i >= 0; i -- ) if ( this.handles[ i ].hit( x, y, this ) ) return this.handles[ i ];
		return null;

	}

	_bindPointer() {

		const canvas = this.canvas;

		// Touch: claim the gesture (block page scroll) only when it lands on a handle or a camera control.
		canvas.addEventListener( 'touchstart', ( e ) => {

			const t = e.changedTouches[ 0 ];
			const p = this._local( t );
			if ( this._hitHandle( p.x, p.y ) || this.control || this.options.pointer ) e.preventDefault();

		}, { passive: false } );

		canvas.addEventListener( 'pointerdown', ( e ) => {

			if ( e.button !== 0 || this._drag ) return;
			const p = this._local( e );
			const handle = this._hitHandle( p.x, p.y );

			if ( handle ) {

				const hp = handle.px( this );
				this._drag = { kind: 'handle', handle, dx: p.x - hp.x, dy: p.y - hp.y, id: e.pointerId };
				handle.active = true;
				canvas.style.cursor = 'grabbing';

			} else if ( this.control ) {

				this._drag = { kind: 'control', id: e.pointerId };
				this.control.begin( p.x, p.y, e.timeStamp, this.width, this.height );
				canvas.style.cursor = 'grabbing';

			} else if ( this.options.pointer ) {

				this._drag = { kind: 'pointer', id: e.pointerId };
				this.options.pointer( this, 'down', p.x, p.y );
				this.wake();

			} else return;

			canvas.setPointerCapture( e.pointerId );
			e.preventDefault();
			this.invalidate();

		} );

		canvas.addEventListener( 'pointermove', ( e ) => {

			const p = this._local( e );
			const d = this._drag;

			if ( d === null ) {

				const h = this._hitHandle( p.x, p.y );
				for ( const hh of this.handles ) {

					const hov = hh === h;
					if ( hh.hover !== hov ) {

						hh.hover = hov;
						this.invalidate( false );

					}

				}

				canvas.style.cursor = h || this.control ? 'grab' : ( this.options.pointer ? 'crosshair' : '' );
				return;

			}

			if ( e.pointerId !== d.id ) return;
			if ( d.kind === 'handle' ) {

				d.handle.moveTo( p.x - d.dx, p.y - d.dy, this );
				this.wake();

			} else if ( d.kind === 'pointer' ) {

				this.options.pointer( this, 'move', p.x, p.y );
				this.wake();

			} else this.control.drag( p.x, p.y, e.timeStamp );

		} );

		const up = ( e ) => {

			const d = this._drag;
			if ( d === null || e.pointerId !== d.id ) return;
			if ( d.kind === 'handle' ) d.handle.active = false;
			else if ( d.kind === 'pointer' ) {

				const p = this._local( e );
				this.options.pointer( this, 'up', p.x, p.y );

			} else this.control.end( e.timeStamp );
			this._drag = null;
			canvas.style.cursor = '';
			if ( canvas.hasPointerCapture( e.pointerId ) ) canvas.releasePointerCapture( e.pointerId );
			this.invalidate();

		};

		canvas.addEventListener( 'pointerup', up );
		canvas.addEventListener( 'pointercancel', up );

	}

}
