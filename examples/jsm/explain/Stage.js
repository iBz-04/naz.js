import { WebGLRenderer } from 'naz.js';

const BUCKET = 256; // backing store grows in 256 px steps so figures of different sizes never trigger a resize

/**
 * One per page. Owns the single WebGL context that every figure renders through,
 * and the single animation loop that drives every figure.
 *
 * Rendering model: a figure renders its scene into the bottom-left corner of the
 * shared (detached) canvas, then copies that corner into its own 2D canvas. The
 * shared canvas only ever grows, so mixed figure sizes cost nothing.
 *
 * Scheduling model: figures repaint only when invalidated or while running.
 * Off-screen figures are skipped. Figures marked `exclusive` (expensive simulations)
 * run only while they are the most visible exclusive figure on screen.
 */
class Stage {

	constructor( { maxPixelRatio = 2, antialias = true } = {} ) {

		this.maxPixelRatio = maxPixelRatio;
		this.figures = new Set();
		this.contextLost = false;

		this._antialias = antialias;
		this._renderer = null;
		this._width = 0;
		this._height = 0;

		this._frame = 0;
		this._lastTime = 0;
		this._tick = this._tick.bind( this );

		this._activeExclusive = null;
		this._exclusiveDirty = true;

		this.reducedMotion = typeof matchMedia === 'function' && matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		this.coarsePointer = typeof matchMedia === 'function' && matchMedia( '(pointer: coarse)' ).matches;

		this._observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver( ( entries ) => {

			for ( const e of entries ) {

				const fig = e.target.__nazFigure;
				if ( fig === undefined ) continue;
				fig.visible = e.isIntersecting;
				if ( fig.visible ) fig.invalidate();

			}

			this._exclusiveDirty = true;
			this.request();

		}, { rootMargin: '300px' } ) : null;

		if ( typeof window !== 'undefined' ) {

			window.addEventListener( 'scroll', () => {

				this._exclusiveDirty = true;
				this.request();

			}, { passive: true } );

			document.addEventListener( 'visibilitychange', () => {

				this._lastTime = 0; // do not count hidden time as elapsed simulation time
				if ( ! document.hidden ) this.request();

			} );

		}

	}

	/** Device pixel ratio actually used for backing stores. */
	get pixelRatio() {

		return Math.min( typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, this.maxPixelRatio );

	}

	/** The shared renderer, created on first use. */
	get renderer() {

		if ( this._renderer === null ) {

			const r = new WebGLRenderer( {
				antialias: this._antialias,
				alpha: true,
				premultipliedAlpha: true,
				stencil: true, // section cuts count surfaces in the stencil buffer
				preserveDrawingBuffer: false,
				powerPreference: 'high-performance'
			} );
			r.setPixelRatio( 1 ); // we size in device pixels ourselves
			r.setClearColor( 0x000000, 0 );
			r.localClippingEnabled = true; // per-material clipping planes drive cutaways

			const canvas = r.domElement;
			canvas.addEventListener( 'webglcontextlost', ( e ) => {

				e.preventDefault();
				this.contextLost = true;

			} );
			canvas.addEventListener( 'webglcontextrestored', () => {

				this.contextLost = false;
				for ( const f of this.figures ) f.invalidate();

			} );

			this._renderer = r;

		}

		return this._renderer;

	}

	/**
	 * @param {Figure} figure
	 */
	add( figure ) {

		this.figures.add( figure );
		if ( this._observer ) this._observer.observe( figure.container );
		else figure.visible = true;
		this._exclusiveDirty = true;
		this.request();

	}

	/**
	 * @param {Figure} figure
	 */
	remove( figure ) {

		this.figures.delete( figure );
		if ( this._observer ) this._observer.unobserve( figure.container );
		if ( this._activeExclusive === figure ) this._activeExclusive = null;
		this._exclusiveDirty = true;

	}

	/** Schedules one frame if none is pending. */
	request() {

		if ( this._frame === 0 && typeof requestAnimationFrame === 'function' ) this._frame = requestAnimationFrame( this._tick );

	}

	/**
	 * Renders `scene` from `camera` at `width` x `height` device pixels and copies the
	 * result into `ctx` at device-pixel origin (dx, dy).
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Scene} scene
	 * @param {Camera} camera
	 * @param {number} width
	 * @param {number} height
	 * @param {number} [dx=0]
	 * @param {number} [dy=0]
	 */
	renderToContext( ctx, scene, camera, width, height, dx = 0, dy = 0 ) {

		if ( this.contextLost || width <= 0 || height <= 0 ) return false;

		const r = this.renderer;
		this._ensureSize( width, height );

		r.setScissorTest( true );
		r.setViewport( 0, 0, width, height );
		r.setScissor( 0, 0, width, height );

		updateLineResolutions( scene, width, height );
		r.render( scene, camera );

		ctx.drawImage( r.domElement, 0, this._height - height, width, height, dx, dy, width, height );
		return true;

	}

	_ensureSize( w, h ) {

		if ( w <= this._width && h <= this._height ) return;
		this._width = Math.max( this._width, Math.ceil( w / BUCKET ) * BUCKET );
		this._height = Math.max( this._height, Math.ceil( h / BUCKET ) * BUCKET );
		this.renderer.setSize( this._width, this._height, false );

	}

	_pickExclusive() {

		this._exclusiveDirty = false;
		const vh = window.innerHeight || document.documentElement.clientHeight;
		let best = null, bestScore = 0;

		for ( const f of this.figures ) {

			if ( ! f.exclusive || ! f.visible ) continue;
			const r = f.container.getBoundingClientRect();
			const visible = Math.max( 0, Math.min( r.bottom, vh ) - Math.max( r.top, 0 ) );
			const score = r.height > 0 ? visible / r.height : 0;
			if ( score > bestScore ) {

				bestScore = score;
				best = f;

			}

		}

		if ( best !== this._activeExclusive ) {

			const prev = this._activeExclusive;
			this._activeExclusive = best;
			if ( prev ) prev._setActive( false );
			if ( best ) best._setActive( true );

		}

	}

	_tick( time ) {

		this._frame = 0;
		if ( typeof document !== 'undefined' && document.hidden ) return;

		const dt = this._lastTime ? Math.min( ( time - this._lastTime ) / 1000, 1 / 20 ) : 0;
		this._lastTime = time;

		if ( this._exclusiveDirty ) this._pickExclusive();

		let keepGoing = false;

		for ( const f of this.figures ) {

			if ( ! f.visible ) continue; // off-screen figures neither advance nor paint; the observer wakes them
			const running = f.isRunning();
			if ( running ) keepGoing = true;
			if ( running ) f._advance( dt );
			if ( running || f.dirty ) f._paint( time );
			if ( f._wantsFrame() ) keepGoing = true;

		}

		if ( keepGoing ) this.request();
		else this._lastTime = 0;

	}

}

/** Fat lines and silhouettes need the viewport size to keep their pixel widths exact. */
function updateLineResolutions( scene, w, h ) {

	scene.traverseVisible( ( o ) => {

		const m = o.material;
		if ( ! m ) return;
		if ( m.isLineMaterial ) m.resolution.set( w, h );
		else if ( m.userData.nazResolution ) m.uniforms.resolution.value.set( w, h );

	} );

}

let defaultStage = null;

/**
 * The page's shared stage.
 *
 * @return {Stage}
 */
function getStage() {

	if ( defaultStage === null ) defaultStage = new Stage();
	return defaultStage;

}

export { Stage, getStage };
