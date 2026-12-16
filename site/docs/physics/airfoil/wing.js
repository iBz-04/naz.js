// The flow round a wing: first the pressure field is put together by hand, one region at a time,
// to see what each region does to the air, then the same field is left to a simulation, and its
// push on the surface is added up into lift and drag as the wing is tilted until it stalls.
import { Scene, OrthographicCamera, BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Group, DoubleSide } from 'naz.js';
import { Figure, palette, label, labelSize, withAlpha, shade, arrow, line, feather, font, smoothstep, clamp } from 'naz.js/explain';
import { AirfoilFlow, glslPressureMap, glslColormap, ROCKET } from 'naz.js/explain/sim';

/** The grid every simulated figure of the article uses: modest, so that a step costs about a millisecond. */
export const GRID = { radial: 64, around: 128, reynolds: 3e4, farField: 12, wallSpacing: 0.5, courant: 0.8 };

const PIVOT = 0.5; // the wing turns about the middle of its chord
const DEG = Math.PI / 180;
const MINUS = '−';

/**
 * A number of degrees or per cent written with a true minus sign.
 *
 * @param {number} value
 * @param {number} [digits=1]
 * @return {string}
 */
export function signed( value, digits = 1 ) {

	const text = Math.abs( value ).toFixed( digits );
	return ( value < 0 && Number( text ) !== 0 ? MINUS : '' ) + text;

}

/**
 * A colour made translucent, for palette entries that may be written with three hex digits.
 *
 * @param {string} hex
 * @param {number} alpha
 * @return {string}
 */
function tone( hex, alpha ) {

	return withAlpha( hex.length === 4 ? '#' + hex[ 1 ] + hex[ 1 ] + hex[ 2 ] + hex[ 2 ] + hex[ 3 ] + hex[ 3 ] : hex, alpha );

}

/**
 * The fractional index of `s` in the increasing array `lines`.
 *
 * @param {Float64Array} lines
 * @param {number} s
 * @return {number}
 */
function lineIndex( lines, s ) {

	const n = lines.length;
	if ( s <= lines[ 0 ] ) return 0;
	if ( s >= lines[ n - 1 ] ) return n - 1;
	let lo = 0, hi = n - 1;
	while ( hi - lo > 1 ) {

		const mid = ( lo + hi ) >> 1;
		if ( lines[ mid ] > s ) hi = mid; else lo = mid;

	}

	return lo + ( s - lines[ lo ] ) / ( lines[ hi ] - lines[ lo ] );

}

// --- the view --------------------------------------------------------------------------------------

/**
 * Maps between the wing's own axes (chord from 0 to 1 along x) and the figure. The wind always
 * blows from left to right on the page, so a wing at an angle of attack is drawn turned about
 * the middle of its chord, and the simulation's grid, which is fixed to the wing, turns with it.
 *
 * @return {Object} Call `frame` once per paint, then `put( x, y )` fills `X`, `Y` (px) and
 *     `lift( X, Y )` fills `x`, `y` (chords).
 */
function createView() {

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

		const dx = x - PIVOT, rx = PIVOT + dx * v.ca + y * v.sa, ry = - dx * v.sa + y * v.ca;
		v.X = v.x0 + v.W / 2 + ( rx - v.cx ) * v.scale;
		v.Y = v.H / 2 - ( ry - v.cy ) * v.scale;

	};

	v.lift = ( X, Y ) => {

		const rx = v.cx + ( X - v.x0 - v.W / 2 ) / v.scale - PIVOT, ry = v.cy - ( Y - v.H / 2 ) / v.scale;
		v.x = PIVOT + rx * v.ca - ry * v.sa;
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
		group.position.set( PIVOT, 0, 0 );
		group.rotation.z = - Math.atan2( v.sa, v.ca );
		group.children[ 0 ].position.set( - PIVOT, 0, 0 );

	};

	return v;

}

// --- the field, painted on the grid ---------------------------------------------------------------

const FIELD_VERTEX = /* glsl */`
attribute float value;
varying float vValue;
void main() {
	vValue = value;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const fieldFragment = ( high, low ) => /* glsl */`
uniform float uMode;
uniform float uPixel;
varying float vValue;
${ glslPressureMap( high, low ) }
${ glslColormap( 'speedColor', ROCKET ) }
void main() {
	vec4 colour = uMode < 0.5 ? pressureColor( vValue, 0.25, 0.42, uPixel ) : vec4( speedColor( vValue ), 1.0 );
	gl_FragColor = colour;
	#include <colorspace_fragment>
	gl_FragColor.rgb *= gl_FragColor.a;
}
`;

/**
 * A mesh over a flow's grid that shows one number per node: pressure, in two inks that fade to
 * nothing where the pressure is that of the free stream and with a contour line at every equal
 * step, or speed, from dark to light.
 *
 * @param {AirfoilFlow} flow
 * @return {{scene: Scene, camera: OrthographicCamera, group: Group, values: Float32Array, place: Function, show: Function}}
 *     Fill `values`, then call `show( 'pressure' | 'speed', pixelRatio )`; call `place` after the grid changes.
 */
function fieldMesh( flow ) {

	const P = palette(), N = flow.ns * flow.nt;
	const geometry = new BufferGeometry();
	const position = new BufferAttribute( new Float32Array( N * 3 ), 3 ), value = new BufferAttribute( new Float32Array( N ), 1 );
	geometry.setAttribute( 'position', position );
	geometry.setAttribute( 'value', value );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );
	const material = new ShaderMaterial( {
		uniforms: { uMode: { value: 0 }, uPixel: { value: 1 } },
		vertexShader: FIELD_VERTEX,
		fragmentShader: fieldFragment( P.c5, P.c3 ),
		transparent: true,
		premultipliedAlpha: true,
		depthWrite: false,
		depthTest: false,
		side: DoubleSide
	} );
	const mesh = new Mesh( geometry, material ), group = new Group(), scene = new Scene();
	mesh.frustumCulled = false;
	group.add( mesh );
	scene.add( group );

	function place() {

		const a = position.array;
		for ( let k = 0; k < N; k ++ ) {

			a[ 3 * k ] = flow.x[ k ];
			a[ 3 * k + 1 ] = flow.y[ k ];

		}

		position.needsUpdate = true;

	}

	function show( mode, pixelRatio ) {

		material.uniforms.uMode.value = mode === 'speed' ? 1 : 0;
		material.uniforms.uPixel.value = 0.6 * pixelRatio;
		value.needsUpdate = true;

	}

	place();
	return { scene, camera: new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 ), group, values: value.array, place, show };

}

// --- markers and the streaks they leave -----------------------------------------------------------

/**
 * A fixed pool of markers, each with a short record of where it has been, kept in the wing's
 * axes. What moves a marker is up to the figure; this keeps the records and draws them.
 */
class Streaks {

	/**
	 * @param {number} count - Markers in the pool.
	 * @param {number} [trail=22] - Places remembered per marker.
	 */
	constructor( count, trail = 22 ) {

		this.count = count;
		this.trail = trail;
		this.x = new Float32Array( count );
		this.y = new Float32Array( count );
		this.age = new Float32Array( count ).fill( - 1 ); // negative: not in use
		this.life = new Float32Array( count );
		this.a = new Float64Array( count ); // four numbers of state for whatever moves the marker
		this.b = new Float64Array( count );
		this.c = new Float64Array( count );
		this.d = new Float64Array( count );
		this.flag = new Uint8Array( count );
		this.tx = new Float32Array( count * trail );
		this.ty = new Float32Array( count * trail );
		this.head = new Uint16Array( count );
		this.length = new Uint16Array( count );

	}

	start( m, x, y, life ) {

		this.x[ m ] = x;
		this.y[ m ] = y;
		this.age[ m ] = 0;
		this.life[ m ] = life;
		this.head[ m ] = 0;
		this.length[ m ] = 0;
		this.flag[ m ] = 0;

	}

	/** Adds the marker's present place to its record. */
	record( m ) {

		const T = this.trail, h = this.head[ m ];
		this.tx[ m * T + h ] = this.x[ m ];
		this.ty[ m * T + h ] = this.y[ m ];
		this.head[ m ] = ( h + 1 ) % T;
		if ( this.length[ m ] < T ) this.length[ m ] ++;

	}

	clear() {

		this.age.fill( - 1 );

	}

	/** How visible a marker is: it fades in when released and out before it is withdrawn. */
	fade( m ) {

		const age = this.age[ m ];
		return age < 0 ? 0 : smoothstep( 0, 0.12, age ) * ( 1 - smoothstep( this.life[ m ] - 0.35, this.life[ m ], age ) );

	}

	_path( ctx, view, m, from, to ) {

		const T = this.trail, n = this.length[ m ], h = this.head[ m ];
		if ( from >= n ) return;
		// the streak runs from the marker back through its record, newest first
		if ( from === 0 ) {

			view.put( this.x[ m ], this.y[ m ] );
			ctx.moveTo( view.X, view.Y );

		}

		for ( let i = from === 0 ? 0 : from - 1; i < Math.min( to, n ); i ++ ) {

			const k = m * T + ( h - 1 - i + 2 * T ) % T;
			view.put( this.tx[ k ], this.ty[ k ] );
			if ( i === from - 1 ) ctx.moveTo( view.X, view.Y ); else ctx.lineTo( view.X, view.Y );

		}

	}

	/**
	 * Draws markers `first` to `last - 1`: streaks that thin out towards their old end, then the dots.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Object} view
	 * @param {string} color
	 * @param {number} [first=0]
	 * @param {number} [last=this.count]
	 * @param {number} [radius=1.7]
	 * @param {number} [strength=0.5]
	 * @param {number} [stride=1] - Draw only every so many markers, for figures too small to hold them all.
	 */
	draw( ctx, view, color, first = 0, last = this.count, radius = 1.7, strength = 0.5, stride = 1 ) {

		const T = this.trail, bands = 3;
		ctx.lineWidth = radius * 0.8;
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		for ( let band = 0; band < bands; band ++ ) {

			const from = Math.floor( band * T / bands ), to = Math.floor( ( band + 1 ) * T / bands ), alpha = strength * ( 1 - band / bands );
			// markers at full strength share one path; the few that are fading are stroked on their own
			ctx.globalAlpha = alpha;
			ctx.beginPath();
			for ( let m = first; m < last; m += stride ) if ( this.age[ m ] >= 0 && this.fade( m ) > 0.98 ) this._path( ctx, view, m, from, to );
			ctx.stroke();
			for ( let m = first; m < last; m += stride ) {

				if ( this.age[ m ] < 0 ) continue;
				const fade = this.fade( m );
				if ( fade > 0.98 || fade <= 0 ) continue;
				ctx.globalAlpha = alpha * fade;
				ctx.beginPath();
				this._path( ctx, view, m, from, to );
				ctx.stroke();

			}

		}

		for ( let m = first; m < last; m += stride ) {

			if ( this.age[ m ] < 0 ) continue;
			view.put( this.x[ m ], this.y[ m ] );
			ctx.globalAlpha = this.fade( m ) * Math.min( 1, strength * 1.7 );
			ctx.beginPath();
			ctx.arc( view.X, view.Y, radius, 0, Math.PI * 2 );
			ctx.fill();

		}

		ctx.globalAlpha = 1;

	}

}

// --- drawing shared by every figure ---------------------------------------------------------------

/**
 * Fills and outlines the wing from the grid's first line.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} view
 * @param {AirfoilFlow} flow
 * @param {number} [opacity=1] - Of the fill; markers that wrongly end up inside show through a lower one.
 */
function drawWing( ctx, view, flow, opacity = 1 ) {

	const P = palette();
	ctx.beginPath();
	for ( let i = 0; i < flow.nt; i ++ ) {

		view.put( flow.x[ i ], flow.y[ i ] );
		if ( i === 0 ) ctx.moveTo( view.X, view.Y ); else ctx.lineTo( view.X, view.Y );

	}

	ctx.closePath();
	ctx.fillStyle = withAlpha( P.c0, opacity );
	ctx.fill();
	ctx.strokeStyle = P.ink;
	ctx.lineWidth = 1.5;
	ctx.stroke();

}

/**
 * A caption on a rounded tablet, centred on (x, y).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} [alpha=1]
 */
export function tablet( ctx, text, x, y, color, alpha = 1 ) {

	if ( alpha <= 0 ) return;
	const P = palette(), size = labelSize( 16 );
	ctx.save();
	ctx.globalAlpha *= alpha;
	ctx.font = font( size );
	const w = ctx.measureText( text ).width + size * 1.2, h = size * 1.7;
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h / 2, w, h, h * 0.3 );
	ctx.fillStyle = P.paper;
	ctx.globalAlpha *= 0.86;
	ctx.fill();
	ctx.strokeStyle = color;
	ctx.globalAlpha *= 0.3;
	ctx.lineWidth = 1;
	ctx.stroke();
	ctx.restore();
	label( ctx, text, x, y + 0.5, { color, size, halo: 0, alpha } );

}

/**
 * An arrow for a force, with its name beside the head; both fade away as the arrow gets too short to read.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {string} name
 * @param {number} nx - Where the name goes, as an offset from the head in px.
 * @param {number} ny
 */
function forceArrow( ctx, x0, y0, x1, y1, color, name, nx, ny ) {

	const P = palette(), length = Math.hypot( x1 - x0, y1 - y0 );
	if ( length < 0.5 ) return;
	const head = Math.min( 13, Math.max( 4, length * 0.7 ) );
	ctx.save();
	ctx.lineJoin = 'miter';
	arrow( ctx, x0, y0, x1, y1, shade( color, 0.45 ), { width: 6.5, headWidth: head * 1.25 + 4, headLength: head + 2.5 } );
	const ux = ( x1 - x0 ) / length, uy = ( y1 - y0 ) / length;
	if ( length > 6 ) arrow( ctx, x0 + ux * 1.3, y0 + uy * 1.3, x1 - ux * 2.6, y1 - uy * 2.6, color, { width: 3.9, headWidth: head * 1.25, headLength: head } );
	ctx.restore();
	label( ctx, name, x1 + nx, y1 + ny, { color: shade( color, 0.8 ), size: labelSize( 16 ), align: nx > 4 ? 'left' : nx < - 4 ? 'right' : 'center', haloColor: P.paper, alpha: smoothstep( 7, 22, length ) } );

}

/**
 * The curve of settled lift against angle of attack, with a band for how far the lift swings
 * where the flow is unsteady, and a dot for the lift measured in the figure just now.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left of the box, px.
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {Object} curve - `{ from, step, mean, low, high }`: angles in degrees, lift as a coefficient.
 * @param {Array<number>} range - Lowest and highest angle shown, degrees.
 * @param {Array<number>} limits - Lowest and highest lift coefficient shown.
 * @param {number} angle - Present angle of attack, degrees.
 * @param {number} lift - Present lift coefficient, averaged over a little time.
 */
export function liftPlot( ctx, x, y, w, h, curve, range, limits, angle, lift ) {

	const P = palette(), n = curve.mean.length, size = labelSize( 14 );
	const px = ( a ) => x + w * ( a - range[ 0 ] ) / ( range[ 1 ] - range[ 0 ] );
	const py = ( c ) => y + h - h * ( c - limits[ 0 ] ) / ( limits[ 1 ] - limits[ 0 ] );
	const i0 = Math.max( 0, Math.ceil( ( range[ 0 ] - curve.from ) / curve.step ) ), i1 = Math.min( n - 1, Math.floor( ( range[ 1 ] - curve.from ) / curve.step ) );
	ctx.save();
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	const ax = px( clamp( 0, range[ 0 ], range[ 1 ] ) ), ay = py( 0 );
	line( ctx, ax, y, ax, y + h, tone( P.ink, 0.55 ), 1 );
	line( ctx, x, ay, x + w, ay, tone( P.ink, 0.55 ), 1 );
	for ( let a = Math.ceil( range[ 0 ] / 5 ) * 5; a <= range[ 1 ]; a += 5 ) if ( a !== 0 ) line( ctx, px( a ), ay - 3, px( a ), ay + 3, tone( P.ink, 0.55 ), 1 );
	// the band between the least and the greatest lift at each angle
	ctx.beginPath();
	for ( let i = i0; i <= i1; i ++ ) ctx.lineTo( px( curve.from + i * curve.step ), py( curve.high[ i ] ) );
	for ( let i = i1; i >= i0; i -- ) ctx.lineTo( px( curve.from + i * curve.step ), py( curve.low[ i ] ) );
	ctx.closePath();
	ctx.fillStyle = withAlpha( P.c2, 0.16 );
	ctx.fill();
	ctx.beginPath();
	for ( let i = i0; i <= i1; i ++ ) ctx.lineTo( px( curve.from + i * curve.step ), py( curve.mean[ i ] ) );
	ctx.strokeStyle = withAlpha( P.c2, 0.6 );
	ctx.lineWidth = 4;
	ctx.stroke();
	label( ctx, 'lift', ax + ( ax > x + w * 0.5 ? - 7 : 7 ), y + size * 0.5, { color: shade( P.c2, 0.8 ), size, align: ax > x + w * 0.5 ? 'right' : 'left', halo: 0 } );
	label( ctx, 'angle', x + w, ay + size, { color: P.muted, size, align: 'right', halo: 0 } );
	const dx = px( clamp( angle, range[ 0 ], range[ 1 ] ) ), dy = py( clamp( lift, limits[ 0 ], limits[ 1 ] ) );
	ctx.beginPath();
	ctx.arc( dx, dy, 5, 0, Math.PI * 2 );
	ctx.fillStyle = P.c2;
	ctx.fill();
	ctx.strokeStyle = shade( P.c2, 0.45 );
	ctx.lineWidth = 1.5;
	ctx.stroke();
	ctx.restore();

}

// --- a figure of the simulated flow ---------------------------------------------------------------

const _force = { lift: 0, drag: 0, cl: 0, cd: 0, fx: 0, fy: 0, px: 0, py: 0 };
const _spot = { s: 0, t: 0 };

/**
 * A figure of air flowing past a wing section, simulated while it is on screen. Rows of markers
 * are released upstream and leave streaks; the options add the pressure's push on the surface,
 * the forces it sums to, a lattice of velocity arrows, a plot of lift against angle and sliders.
 *
 * @param {HTMLElement} container
 * @param {Array<HTMLElement>} slots - One element per entry of `o.sliders`.
 * @param {Object} o
 * @param {string} o.label - What the figure shows, for readers who cannot see it.
 * @param {number} [o.aspect=1.67]
 * @param {function(Object):Object} [o.shape] - The section's outline for the figure's parameters.
 * @param {Array<string>} [o.shapeKeys] - Parameters that change the outline.
 * @param {Array<Object>} [o.sliders] - `{ key, label, min, max, unit, digits, color }`; the key `angle` is the angle of attack in degrees.
 * @param {Object} [o.params] - Starting values of the parameters (angle in degrees).
 * @param {number} [o.span=3.1] - Chords across the flow's pane.
 * @param {number} [o.cx=0.62] - Point of the wind's axes held in the middle of the pane.
 * @param {number} [o.cy=0]
 * @param {string} [o.field='pressure'] - Or 'speed'.
 * @param {boolean} [o.rake=true] - Release rows of markers upstream.
 * @param {boolean} [o.drop=false] - Let the reader drop markers by clicking or dragging.
 * @param {number} [o.taps=0] - Length of the surface arrows, in chords per unit of pressure; 0 for none.
 * @param {?string} [o.force=null] - 'net' for one arrow, 'parts' for lift and drag.
 * @param {number} [o.forceScale=2.4] - Chords of arrow per unit of force.
 * @param {boolean} [o.protractor=false] - Show the angle of attack on the wing.
 * @param {boolean} [o.arrows=false] - Show the air's velocity on a lattice.
 * @param {?Object} [o.plot=null] - `{ curve, range, limits }` for `liftPlot`.
 * @param {?function(Object):string} [o.caption=null] - Text for the tablet at the bottom.
 * @param {boolean} [o.resettable=false]
 * @return {Figure}
 */
export function flowFigure( container, slots, o ) {

	const P = palette();
	const { aspect = 1.67, span = 3.1, cx = 0.62, cy = 0, field = 'pressure', rake = true, drop = false, taps = 0, force = null, forceScale = 2.4, protractor = false, arrows = false, plot = null, caption = null } = o;
	const makeShape = o.shape || ( () => AirfoilFlow.naca() ), shapeKeys = o.shapeKeys || [];
	const dark = field === 'speed', ink = dark ? '#ffffff' : P.ink;
	const view = createView();

	// markers: rows released upstream, then a ring of slots for the ones the reader drops
	const ROW = 24, ROWS = 9, PERIOD = 0.5, FREE = drop ? 40 : 0, SAMPLE = 0.019;
	const streaks = new Streaks( ROW * ROWS + FREE );
	const TAPS = 46, tapAt = new Float32Array( TAPS );
	const LX = 15, LY = 10, lattice = arrows ? { j: new Float32Array( LX * LY ), i: new Float32Array( LX * LY ), ok: new Uint8Array( LX * LY ), angle: NaN } : null;

	let rig = null, shapeStamp = '', nextRow = 0, rowClock = PERIOD, sampleClock = 0, nextFree = 0, budget = 5;
	let liftNow = 0, dragNow = 0, liftAverage = 0, settled = 0, lastDrop = null;

	const stamp = ( params ) => shapeKeys.map( ( key ) => params[ key ].toFixed( 4 ) ).join( ' ' );

	/** Builds the solver and everything sized by its grid the first time the figure is needed. */
	function ensure( f ) {

		if ( rig ) return rig;
		const flow = new AirfoilFlow( Object.assign( {}, GRID, { angle: f.params.angle * DEG, shape: makeShape( f.params ) } ) );
		const N = flow.ns * flow.nt;
		rig = { flow, mesh: fieldMesh( flow ), gj: new Float32Array( N ), gi: new Float32Array( N ), fresh: false };
		shapeStamp = stamp( f.params );
		placeTaps();
		return rig;

	}

	/** Spreads the surface arrows evenly along the outline. */
	function placeTaps() {

		const { flow } = rig, nt = flow.nt;
		let total = 0;
		for ( let i = 0; i < nt; i ++ ) total += Math.hypot( flow.x[ ( i + 1 ) % nt ] - flow.x[ i ], flow.y[ ( i + 1 ) % nt ] - flow.y[ i ] );
		let run = 0, i = 0;
		for ( let k = 0; k < TAPS; k ++ ) {

			const target = ( k + 0.5 ) / TAPS * total;
			for ( ; i < nt; i ++ ) {

				const l = Math.hypot( flow.x[ ( i + 1 ) % nt ] - flow.x[ i ], flow.y[ ( i + 1 ) % nt ] - flow.y[ i ] );
				if ( run + l >= target ) {

					tapAt[ k ] = i + ( target - run ) / l;
					break;

				}

				run += l;

			}

		}

	}

	/** The velocity of the air at every node, as a rate of change of the grid's own indices. */
	function gridRates() {

		const { flow, gj, gi } = rig, ns = flow.ns, nt = flow.nt, psi = flow.psi, S = flow.s;
		for ( let j = 1; j < ns; j ++ ) {

			const jp = Math.min( j + 1, ns - 1 ), jm = j - 1, span = S[ jp ] - S[ jm ], perLine = span / ( jp - jm );
			for ( let i = 0; i < nt; i ++ ) {

				const k = j * nt + i, ip = j * nt + ( i + 1 ) % nt, im = j * nt + ( i + nt - 1 ) % nt;
				const pt = ( psi[ ip ] - psi[ im ] ) / ( 2 * flow.dth ), ps = ( psi[ jp * nt + i ] - psi[ jm * nt + i ] ) / span;
				gj[ k ] = pt / flow.h2[ k ] / perLine;
				gi[ k ] = - ps / flow.h2[ k ] / flow.dth;

			}

		}

	}

	let rateJ = 0, rateI = 0;
	function rate( fj, fi ) {

		const { flow, gj, gi } = rig, ns = flow.ns, nt = flow.nt;
		const j = Math.min( Math.floor( fj ), ns - 2 ), a = fj - j;
		const i0 = Math.floor( fi ), b = fi - i0, i = ( ( i0 % nt ) + nt ) % nt, i1 = ( i + 1 ) % nt;
		const k00 = j * nt + i, k01 = j * nt + i1, k10 = k00 + nt, k11 = k01 + nt;
		rateJ = ( gj[ k00 ] * ( 1 - a ) + gj[ k10 ] * a ) * ( 1 - b ) + ( gj[ k01 ] * ( 1 - a ) + gj[ k11 ] * a ) * b;
		rateI = ( gi[ k00 ] * ( 1 - a ) + gi[ k10 ] * a ) * ( 1 - b ) + ( gi[ k01 ] * ( 1 - a ) + gi[ k11 ] * a ) * b;

	}

	let atX = 0, atY = 0;
	function where( fj, fi ) {

		const { flow } = rig, ns = flow.ns, nt = flow.nt;
		const j = Math.min( Math.floor( fj ), ns - 2 ), a = fj - j;
		const i0 = Math.floor( fi ), b = fi - i0, i = ( ( i0 % nt ) + nt ) % nt, i1 = ( i + 1 ) % nt;
		const k00 = j * nt + i, k01 = j * nt + i1, k10 = k00 + nt, k11 = k01 + nt;
		atX = ( flow.x[ k00 ] * ( 1 - a ) + flow.x[ k10 ] * a ) * ( 1 - b ) + ( flow.x[ k01 ] * ( 1 - a ) + flow.x[ k11 ] * a ) * b;
		atY = ( flow.y[ k00 ] * ( 1 - a ) + flow.y[ k10 ] * a ) * ( 1 - b ) + ( flow.y[ k01 ] * ( 1 - a ) + flow.y[ k11 ] * a ) * b;

	}

	/** Puts marker `m` at a point of the wing's axes, if that point is in the air. */
	function release( m, x, y, life ) {

		const { flow } = rig, spot = flow.locate( x, y, null, _spot );
		if ( ! spot ) {

			streaks.age[ m ] = - 1;
			return;

		}

		streaks.a[ m ] = lineIndex( flow.s, spot.s );
		streaks.b[ m ] = spot.t / flow.dth;
		streaks.start( m, x, y, life );

	}

	function releaseRow() {

		const hh = view.H / 2 / view.scale, X = view.x0 + view.W * 0.035;
		for ( let k = 0; k < ROW; k ++ ) {

			view.lift( X, view.H / 2 - ( ( k + 0.5 ) / ROW * 2 - 1 ) * hh * 0.94 * view.scale );
			release( nextRow * ROW + k, view.x, view.y, ROWS * PERIOD );

		}

		nextRow = ( nextRow + 1 ) % ROWS;

	}

	function moveMarkers( dt ) {

		const { flow } = rig, top = flow.ns - 1.01, right = view.cx + view.W / 2 / view.scale + 0.3;
		sampleClock += dt;
		const sample = sampleClock >= SAMPLE;
		if ( sample ) sampleClock = 0;
		for ( let m = 0; m < streaks.count; m ++ ) {

			if ( streaks.age[ m ] < 0 ) continue;
			streaks.age[ m ] += dt;
			if ( sample ) streaks.record( m );
			// midpoint step
			let fj = streaks.a[ m ], fi = streaks.b[ m ];
			rate( fj, fi );
			rate( clamp( fj + 0.5 * dt * rateJ, 0, top ), fi + 0.5 * dt * rateI );
			fj = clamp( fj + dt * rateJ, 0, top );
			fi += dt * rateI;
			streaks.a[ m ] = fj;
			streaks.b[ m ] = fi;
			where( fj, fi );
			streaks.x[ m ] = atX;
			streaks.y[ m ] = atY;
			const downwind = PIVOT + ( atX - PIVOT ) * view.ca + atY * view.sa;
			if ( streaks.age[ m ] > streaks.life[ m ] || fj >= top || downwind > right ) streaks.age[ m ] = - 1;

		}

	}

	/** Finds the grid indices of the lattice of velocity arrows, which is fixed to the page. */
	function placeLattice() {

		const { flow } = rig;
		for ( let q = 0; q < LX * LY; q ++ ) {

			const X = view.x0 + ( ( q % LX ) + 0.5 ) / LX * view.W, Y = ( Math.floor( q / LX ) + 0.5 ) / LY * view.H;
			view.lift( X, Y );
			const spot = flow.locate( view.x, view.y, null, _spot );
			lattice.ok[ q ] = spot ? 1 : 0;
			if ( spot ) {

				lattice.j[ q ] = lineIndex( flow.s, spot.s );
				lattice.i[ q ] = spot.t / flow.dth;

			}

		}

	}

	const fig = new Figure( container, {
		aspect,
		simulated: true,
		exclusive: true,
		resettable: !! o.resettable,
		label: o.label,
		params: Object.assign( { angle: 0 }, o.params ),
		pointer: drop ? ( f, type, X, Y ) => {

			if ( ! rig || type === 'up' ) {

				lastDrop = null;
				return;

			}

			if ( lastDrop && Math.hypot( X - lastDrop.X, Y - lastDrop.Y ) < 14 ) return;
			lastDrop = { X, Y };
			view.lift( X, Y );
			release( ROW * ROWS + nextFree, view.x, view.y, 7 );
			nextFree = ( nextFree + 1 ) % FREE;

		} : undefined,
		reset() {

			if ( ! rig ) return;
			rig.flow.reset( rig.flow.angle );
			streaks.clear();
			rowClock = PERIOD;
			liftAverage = 0;
			settled = 0;

		},
		update( f, dt ) {

			const { flow, mesh } = ensure( f );
			if ( view.W === 0 ) return;
			if ( shapeKeys.length && stamp( f.params ) !== shapeStamp ) {

				shapeStamp = stamp( f.params );
				flow.setShape( makeShape( f.params ) );
				mesh.place();
				placeTaps();
				if ( lattice ) lattice.angle = NaN;
				settled = 0;

			}

			// the wing turns towards the slider's angle at a limited rate, so the flow is never jolted
			const target = f.params.angle * DEG, turn = clamp( target - flow.angle, - 0.4 * dt, 0.4 * dt );
			if ( turn !== 0 ) {

				flow.angle += turn;
				settled = 0;

			}

			// as many steps as fit in a few milliseconds, never more than the time that has passed allows
			const before = flow.time, start = performance.now();
			flow.advance( dt * 0.55, budget );
			const took = performance.now() - start;
			if ( took > 7 && budget > 2 ) budget --;
			else if ( took < 4.5 && budget < 9 ) budget ++;
			const passed = flow.time - before;
			gridRates();
			if ( rake ) {

				rowClock += passed;
				if ( rowClock >= PERIOD ) {

					rowClock = 0;
					releaseRow();

				}

			}

			moveMarkers( passed );
			rig.fresh = false;
			settled += passed;
			rig.passed = passed;

		},
		draw( f, ctx ) {

			const { flow, mesh } = ensure( f ), W = f.width, H = f.height;
			const paneW = plot ? W * 0.66 : W;
			view.frame( 0, paneW, H, span, cx, cy, flow.angle );

			// pressure everywhere, then the forces it makes on the surface, eased so that they do not flicker
			const pressure = flow.computePressure(), values = mesh.values, N = flow.ns * flow.nt;
			flow.forces( false, _force );
			const lift = - _force.px * view.sa + _force.py * view.ca, drag = _force.px * view.ca + _force.py * view.sa;
			if ( ! rig.fresh ) {

				const passed = rig.passed || 0, ease = settled < 0.02 ? 1 : 1 - Math.exp( - passed / 0.12 ), slow = 1 - Math.exp( - passed / 1.4 );
				liftNow += ( lift - liftNow ) * ease;
				dragNow += ( drag - dragNow ) * ease;
				liftAverage += ( lift - liftAverage ) * ( settled < 0.02 ? 1 : slow );
				rig.fresh = true;

			}

			if ( dark ) for ( let k = 0; k < N; k ++ ) values[ k ] = Math.hypot( flow.u[ k ], flow.v[ k ] ) / 1.55;
			else for ( let k = 0; k < N; k ++ ) values[ k ] = pressure[ k ] * 2.2;
			mesh.show( field, f.pixelRatio );
			view.aim( mesh.camera, mesh.group );
			f.renderScene( mesh.scene, mesh.camera, 0, 0, paneW, H );

			if ( lattice ) {

				if ( lattice.angle !== flow.angle || lattice.W !== W ) {

					placeLattice();
					lattice.angle = flow.angle;
					lattice.W = W;
					gridRates();

				}

				// each arrow is the path the air there would cover in a fixed short time
				ctx.strokeStyle = tone( ink, 0.32 );
				ctx.lineWidth = 1.2;
				ctx.beginPath();
				const reach = 0.17, head = 3.4;
				for ( let q = 0; q < LX * LY; q ++ ) {

					if ( ! lattice.ok[ q ] ) continue;
					const fj = lattice.j[ q ], fi = lattice.i[ q ];
					rate( fj, fi );
					where( fj, fi );
					view.put( atX, atY );
					const X0 = view.X, Y0 = view.Y;
					where( clamp( fj + rateJ * 0.01, 0, flow.ns - 1.01 ), fi + rateI * 0.01 );
					view.put( atX, atY );
					const dx = ( view.X - X0 ) / 0.01 * reach, dy = ( view.Y - Y0 ) / 0.01 * reach, l = Math.hypot( dx, dy );
					if ( l < 1.5 ) continue;
					const ux = dx / l, uy = dy / l, X1 = X0 + dx / 2, Y1 = Y0 + dy / 2, h = Math.min( head, l * 0.4 );
					ctx.moveTo( X0 - dx / 2, Y0 - dy / 2 );
					ctx.lineTo( X1, Y1 );
					ctx.moveTo( X1 - ( ux - uy * 0.7 ) * h, Y1 - ( uy + ux * 0.7 ) * h );
					ctx.lineTo( X1, Y1 );
					ctx.lineTo( X1 - ( ux + uy * 0.7 ) * h, Y1 - ( uy - ux * 0.7 ) * h );

				}

				ctx.stroke();

			}

			ctx.save();
			ctx.beginPath();
			ctx.rect( 0, 0, paneW, H );
			ctx.clip();
			if ( rake ) streaks.draw( ctx, view, ink, 0, ROW * ROWS, paneW < 480 ? 1.3 : 1.7, dark ? 0.6 : 0.5, paneW < 480 ? 2 : 1 );
			if ( drop ) streaks.draw( ctx, view, dark ? P.c0 : P.c1, ROW * ROWS, streaks.count, 2.6, 0.85 );
			ctx.restore();
			feather( ctx, W, H, { left: paneW * 0.07, right: plot ? 0 : paneW * 0.07 } );
			if ( plot ) {

				// the flow's own right edge fades out ahead of the plot
				ctx.save();
				ctx.globalCompositeOperation = 'destination-out';
				const g = ctx.createLinearGradient( paneW * 0.9, 0, paneW, 0 );
				g.addColorStop( 0, 'rgba(0,0,0,0)' );
				g.addColorStop( 1, 'rgba(0,0,0,1)' );
				ctx.fillStyle = g;
				ctx.fillRect( paneW * 0.9, 0, W - paneW * 0.9, H );
				ctx.restore();

			}

			drawWing( ctx, view, flow );

			if ( protractor ) {

				// the chord line, the direction the wind comes from, and the angle between them
				const lead = 0.62, r = 0.2 * view.scale, a = flow.angle;
				view.put( PIVOT, 0 );
				const X = view.X, Y = view.Y;
				ctx.strokeStyle = shade( P.c0, 0.62 );
				ctx.lineWidth = 1.2;
				ctx.beginPath();
				view.put( 0.02, 0 );
				ctx.moveTo( view.X, view.Y );
				view.put( 0.985, 0 );
				ctx.lineTo( view.X, view.Y );
				ctx.stroke();
				line( ctx, X - ( PIVOT + lead ) * view.scale, Y, X, Y, P.ink, 1.4 );
				const show = smoothstep( 0.3 * DEG, 1.5 * DEG, Math.abs( a ) );
				if ( show > 0 ) {

					ctx.save();
					ctx.globalAlpha = show;
					ctx.beginPath();
					ctx.moveTo( X, Y );
					ctx.arc( X, Y, r, Math.PI, Math.PI + a, a < 0 );
					ctx.closePath();
					ctx.fillStyle = withAlpha( shade( P.c0, 0.55 ), 0.55 );
					ctx.fill();
					ctx.beginPath();
					ctx.arc( X, Y, r, Math.PI, Math.PI + a, a < 0 );
					ctx.strokeStyle = shade( P.c0, 0.45 );
					ctx.lineWidth = 2;
					ctx.stroke();
					ctx.restore();

				}

				ctx.beginPath();
				ctx.arc( X, Y, 2.8, 0, Math.PI * 2 );
				ctx.fillStyle = P.c0;
				ctx.fill();
				ctx.strokeStyle = P.ink;
				ctx.lineWidth = 1.2;
				ctx.stroke();

			}

			if ( taps > 0 ) {

				// pressure above the free stream's pushes on the surface, pressure below it pulls
				const nt = flow.nt;
				for ( let k = 0; k < TAPS; k ++ ) {

					const i = Math.floor( tapAt[ k ] ), b = tapAt[ k ] - i, i1 = ( i + 1 ) % nt;
					const x = flow.x[ i ] * ( 1 - b ) + flow.x[ i1 ] * b, y = flow.y[ i ] * ( 1 - b ) + flow.y[ i1 ] * b;
					let nx = flow.xs[ i ] * ( 1 - b ) + flow.xs[ i1 ] * b, ny = flow.ys[ i ] * ( 1 - b ) + flow.ys[ i1 ] * b;
					const n = Math.hypot( nx, ny ), p = pressure[ i ] * ( 1 - b ) + pressure[ i1 ] * b, l = Math.min( Math.abs( p ) * taps, 0.6 );
					nx /= n;
					ny /= n;
					if ( l * view.scale < 1.5 ) continue;
					view.put( x + nx * 0.006, y + ny * 0.006 );
					const X0 = view.X, Y0 = view.Y;
					view.put( x + nx * ( l + 0.006 ), y + ny * ( l + 0.006 ) );
					const s = clamp( l * view.scale / 9, 0.45, 1 ), look = { width: 1.5, headWidth: 6.5 * s, headLength: 7.5 * s };
					if ( p > 0 ) arrow( ctx, view.X, view.Y, X0, Y0, P.ink, look ); else arrow( ctx, X0, Y0, view.X, view.Y, P.ink, look );

				}

			}

			if ( force ) {

				view.put( PIVOT, 0 );
				const X = view.X, Y = view.Y, k = forceScale * view.scale, top = H * 0.46;
				const up = clamp( liftNow * k, - top, top ), along = clamp( dragNow * k, - paneW * 0.3, paneW * 0.3 );
				if ( force === 'net' ) forceArrow( ctx, X, Y, X + along, Y - up, P.c2, 'net force', Math.abs( up ) > 12 ? 10 : 0, Math.abs( up ) > 12 ? 0 : - 16 );
				else {

					forceArrow( ctx, X, Y, X + along, Y, P.c1, 'drag', 8, 12 );
					forceArrow( ctx, X, Y, X, Y - up, P.c2, 'lift', 10, up > 0 ? 6 : - 6 );

				}

				ctx.beginPath();
				ctx.arc( X, Y, 2.8, 0, Math.PI * 2 );
				ctx.fillStyle = P.ink;
				ctx.fill();

			}

			if ( plot ) {

				const x0 = paneW + W * 0.03, w = W - x0 - W * 0.035;
				line( ctx, paneW, H * 0.06, paneW, H * 0.94, tone( P.ink, 0.35 ), 1, [ 3, 4 ] );
				liftPlot( ctx, x0, H * 0.08, w, H * 0.84, plot.curve, plot.range, plot.limits, flow.angle / DEG, liftAverage * 2 );

			}

			if ( caption ) tablet( ctx, caption( f.params, flow ), paneW / 2, H - labelSize( 16 ) * 1.45, dark ? P.text : shade( P.c0, 0.5 ) );
			if ( drop ) label( ctx, 'click to drop markers', paneW - 12, labelSize( 14 ), { color: dark ? '#ffffff' : P.muted, size: labelSize( 14 ), align: 'right', weight: 400, haloColor: dark ? 'rgba(0,0,0,0.35)' : P.paper } );

		}
	} );

	( o.sliders || [] ).forEach( ( s, k ) => {

		const digits = s.digits ?? 1;
		fig.slider( slots[ k ], s.key, {
			label: s.label,
			map: ( t ) => s.min + ( s.max - s.min ) * t,
			unmap: ( value ) => ( value - s.min ) / ( s.max - s.min ),
			format: ( t ) => `${ ( s.min + ( s.max - s.min ) * t ).toFixed( digits ) } ${ s.unit || 'degrees' }`,
			color: s.color || shade( P.c0, 0.8 )
		} );

	} );
	return fig;

}

const angleCaption = ( params, flow ) => `angle of attack ${ signed( flow.angle / DEG ) }°`;
const ANGLE = ( min, max ) => ( { key: 'angle', label: 'Angle of attack', min, max } );

// --- a figure of markers steered by a pressure field set by hand ----------------------------------

const _from = { s: 0, t: 0 };

/**
 * A figure in which nothing moves the markers but pressure: each one is pushed from high
 * pressure towards low, starting at the speed of the wind. The field is the exact pressure of
 * the ideal flow round the section, split into the high pressure ahead, the low pressure above
 * and below and the high pressure behind, and each part can be scaled, so that the reader can
 * see what every part is for and what goes wrong without it.
 *
 * @param {HTMLElement} container
 * @param {Array<HTMLElement>} slots - One element per entry of `o.sliders`.
 * @param {Object} o
 * @param {string} o.label
 * @param {Object} o.params - `front`, `sides`, `rear` (multiples of the true field) and `speed` (of the wind).
 * @param {Array<Object>} [o.sliders] - `{ key, label, min, max, color }`.
 * @param {function(Object):string} [o.caption]
 * @param {number} [o.span=3.1]
 * @param {number} [o.cx=0.5]
 * @param {number} [o.gain=2.2] - How strongly a unit of pressure is inked.
 * @return {Figure}
 */
function idealFigure( container, slots, o ) {

	const P = palette(), { span = 3.1, cx = 0.5, gain = 2.2 } = o;
	const ROW = 24, ROWS = 10, GAP = 0.42, SAMPLE = 0.016, STEP = 0.004;
	const streaks = new Streaks( ROW * ROWS ), view = createView();
	let rig = null, nextRow = 0, rowClock = GAP, sampleClock = 0, blended = '', tick = 0;

	function ensure() {

		if ( rig ) return rig;
		const flow = new AirfoilFlow( { radial: 72, around: 256, farField: 8, angle: 0, reynolds: 1000, shape: AirfoilFlow.naca() } );
		const N = flow.ns * flow.nt, p = flow.potentialPressure( 0 );
		const front = new Float32Array( N ), sides = new Float32Array( N ), rear = new Float32Array( N );
		for ( let k = 0; k < N; k ++ ) {

			const behind = smoothstep( 0.35, 0.65, flow.x[ k ] );
			front[ k ] = Math.max( p[ k ], 0 ) * ( 1 - behind );
			rear[ k ] = Math.max( p[ k ], 0 ) * behind;
			sides[ k ] = Math.min( p[ k ], 0 );

		}

		rig = { flow, mesh: fieldMesh( flow ), front, sides, rear, q: new Float32Array( N ), qx: new Float32Array( N ), qy: new Float32Array( N ) };
		return rig;

	}

	/** Adds the three parts in the proportions the sliders ask for, and finds the slope of the sum. */
	function blend( params ) {

		const { flow, front, sides, rear, q, qx, qy } = rig, ns = flow.ns, nt = flow.nt, S = flow.s, N = ns * nt;
		for ( let k = 0; k < N; k ++ ) q[ k ] = params.front * front[ k ] + params.sides * sides[ k ] + params.rear * rear[ k ];
		for ( let j = 0; j < ns; j ++ ) {

			const jp = Math.min( j + 1, ns - 1 ), jm = Math.max( j - 1, 0 );
			for ( let i = 0; i < nt; i ++ ) {

				const k = j * nt + i;
				const qs = ( q[ jp * nt + i ] - q[ jm * nt + i ] ) / ( S[ jp ] - S[ jm ] );
				const qt = ( q[ j * nt + ( i + 1 ) % nt ] - q[ j * nt + ( i + nt - 1 ) % nt ] ) / ( 2 * flow.dth );
				qx[ k ] = ( flow.xs[ k ] * qs - flow.ys[ k ] * qt ) / flow.h2[ k ];
				qy[ k ] = ( flow.ys[ k ] * qs + flow.xs[ k ] * qt ) / flow.h2[ k ];

			}

		}

	}

	function releaseRow( speed ) {

		const hh = view.H / 2 / view.scale, x = view.cx - view.W / 2 / view.scale + span * 0.035;
		for ( let k = 0; k < ROW; k ++ ) {

			const m = nextRow * ROW + k;
			streaks.start( m, x, ( ( k + 0.5 ) / ROW * 2 - 1 ) * hh * 0.94, ROWS * GAP / speed );
			streaks.a[ m ] = speed;
			streaks.b[ m ] = 0;
			streaks.flag[ m ] = 1;

		}

		nextRow = ( nextRow + 1 ) % ROWS;

	}

	function move( h ) {

		const { flow, qx, qy } = rig, ns = flow.ns, nt = flow.nt;
		const right = view.cx + view.W / 2 / view.scale + 0.3, top = view.H / 2 / view.scale + 0.3;
		sampleClock += h;
		const sample = sampleClock >= SAMPLE;
		if ( sample ) sampleClock = 0;
		tick ++;
		for ( let m = 0; m < streaks.count; m ++ ) {

			if ( streaks.age[ m ] < 0 ) continue;
			streaks.age[ m ] += h;
			if ( sample ) streaks.record( m );
			const x = streaks.x[ m ], y = streaks.y[ m ];
			// find the marker on the grid, starting from where it was; one that is inside the wing feels nothing
			let spot = null;
			if ( streaks.flag[ m ] === 0 ) {

				_from.s = streaks.c[ m ];
				_from.t = streaks.d[ m ];
				spot = flow.locate( x, y, _from, _spot );

			} else if ( ( tick + m ) % 4 === 0 ) spot = flow.locate( x, y, null, _spot );

			if ( spot ) {

				streaks.flag[ m ] = 0;
				streaks.c[ m ] = spot.s;
				streaks.d[ m ] = spot.t;
				const fj = Math.min( lineIndex( flow.s, spot.s ), ns - 1.001 ), fi = spot.t / flow.dth;
				const j = Math.floor( fj ), a = fj - j, i = Math.floor( fi ) % nt, b = fi - Math.floor( fi ), i1 = ( i + 1 ) % nt;
				const k00 = j * nt + i, k01 = j * nt + i1, k10 = k00 + nt, k11 = k01 + nt;
				const gx = ( qx[ k00 ] * ( 1 - a ) + qx[ k10 ] * a ) * ( 1 - b ) + ( qx[ k01 ] * ( 1 - a ) + qx[ k11 ] * a ) * b;
				const gy = ( qy[ k00 ] * ( 1 - a ) + qy[ k10 ] * a ) * ( 1 - b ) + ( qy[ k01 ] * ( 1 - a ) + qy[ k11 ] * a ) * b;
				// density is 1, so the acceleration is minus the slope of the pressure
				streaks.a[ m ] -= gx * h;
				streaks.b[ m ] -= gy * h;

			} else streaks.flag[ m ] = 1;

			streaks.x[ m ] = x + streaks.a[ m ] * h;
			streaks.y[ m ] = y + streaks.b[ m ] * h;
			if ( streaks.age[ m ] > streaks.life[ m ] || streaks.x[ m ] > right || Math.abs( streaks.y[ m ] ) > top ) streaks.age[ m ] = - 1;

		}

	}

	const fig = new Figure( container, {
		aspect: o.aspect || 1.67,
		simulated: true,
		label: o.label,
		params: Object.assign( { front: 1, sides: 0, rear: 0, speed: 1 }, o.params ),
		fixedStep: 1 / 120,
		step( f, h ) {

			if ( ! rig || view.W === 0 ) return;
			const key = `${ f.params.front } ${ f.params.sides } ${ f.params.rear }`;
			if ( key !== blended ) {

				blended = key;
				blend( f.params );

			}

			const time = h * 0.62, n = Math.ceil( time / STEP );
			for ( let k = 0; k < n; k ++ ) {

				rowClock += time / n * f.params.speed;
				if ( rowClock >= GAP ) {

					rowClock = 0;
					releaseRow( f.params.speed );

				}

				move( time / n );

			}

		},
		draw( f, ctx ) {

			const { flow, mesh, q } = ensure(), W = f.width, H = f.height, N = flow.ns * flow.nt;
			view.frame( 0, W, H, span, cx, 0, 0 );
			const key = `${ f.params.front } ${ f.params.sides } ${ f.params.rear }`;
			if ( key !== blended ) {

				blended = key;
				blend( f.params );

			}

			for ( let k = 0; k < N; k ++ ) mesh.values[ k ] = q[ k ] * gain;
			mesh.show( 'pressure', f.pixelRatio );
			view.aim( mesh.camera, mesh.group );
			f.renderScene( mesh.scene, mesh.camera );
			streaks.draw( ctx, view, P.ink, 0, streaks.count, W < 480 ? 1.3 : 1.7, 0.5, W < 480 ? 2 : 1 );
			feather( ctx, W, H, { left: W * 0.07, right: W * 0.07 } );
			drawWing( ctx, view, flow, 0.78 );
			if ( o.caption ) tablet( ctx, o.caption( f.params ), W / 2, H - labelSize( 16 ) * 1.45, P.text );

		}
	} );

	( o.sliders || [] ).forEach( ( s, k ) => {

		fig.slider( slots[ k ], s.key, {
			label: s.label,
			map: ( t ) => s.min + ( s.max - s.min ) * t,
			unmap: ( value ) => ( value - s.min ) / ( s.max - s.min ),
			format: ( t ) => `${ Math.round( ( s.min + ( s.max - s.min ) * t ) * 100 ) } per cent`,
			color: s.color
		} );

	} );
	return fig;

}

const percent = ( value ) => `${ signed( value * 100, 0 ) } %`;

// --- settled lift against angle of attack, from long runs of the same solver on the same grid -----

/** Lift coefficient of the symmetric section, 15 % thick, for every degree from −20 to 20: its mean and its least and greatest values once the flow has developed. */
export const LIFT_SYMMETRIC = {
	from: - 20, step: 1,
	mean: [ - 1.096, - 1.099, - 1.01, - 1, - 0.906, - 0.891, - 0.867, - 0.743, - 0.639, - 0.586, - 0.521, - 0.456, - 0.4, - 0.341, - 0.294, - 0.25, - 0.189, - 0.144, - 0.091, - 0.051, 0, 0.051, 0.091, 0.144, 0.189, 0.25, 0.294, 0.341, 0.4, 0.456, 0.521, 0.586, 0.639, 0.743, 0.867, 0.891, 0.906, 1, 1.01, 1.099, 1.096 ],
	low: [ - 1.54, - 1.574, - 1.498, - 1.241, - 1.542, - 1.391, - 1.068, - 0.911, - 0.712, - 0.634, - 0.554, - 0.48, - 0.414, - 0.348, - 0.299, - 0.257, - 0.195, - 0.146, - 0.094, - 0.051, 0, 0.05, 0.087, 0.139, 0.179, 0.238, 0.286, 0.328, 0.381, 0.43, 0.483, 0.536, 0.545, 0.576, 0.612, 0.453, 0.534, 0.634, 0.595, 0.7, 0.703 ],
	high: [ - 0.703, - 0.7, - 0.595, - 0.634, - 0.534, - 0.453, - 0.612, - 0.576, - 0.545, - 0.536, - 0.483, - 0.43, - 0.381, - 0.328, - 0.286, - 0.238, - 0.179, - 0.139, - 0.087, - 0.05, 0, 0.051, 0.094, 0.146, 0.195, 0.257, 0.299, 0.348, 0.414, 0.48, 0.554, 0.634, 0.712, 0.911, 1.068, 1.391, 1.542, 1.241, 1.498, 1.574, 1.54 ]
};

/** The same for the section whose mean line rises to 2 % of the chord, from −5 to 19 degrees. */
export const LIFT_CAMBERED = {
	from: - 5, step: 1,
	mean: [ - 0.089, - 0.042, - 0.006, 0.036, 0.086, 0.137, 0.191, 0.231, 0.289, 0.338, 0.386, 0.448, 0.507, 0.565, 0.627, 0.687, 0.753, 0.796, 0.876, 1.017, 1.03, 0.999, 1.071, 1.121, 1.179 ],
	low: [ - 0.094, - 0.046, - 0.006, 0.035, 0.086, 0.137, 0.19, 0.23, 0.282, 0.333, 0.378, 0.434, 0.49, 0.54, 0.598, 0.65, 0.704, 0.726, 0.765, 0.791, 0.588, 0.668, 0.731, 0.777, 0.826 ],
	high: [ - 0.081, - 0.033, - 0.003, 0.04, 0.088, 0.138, 0.191, 0.231, 0.292, 0.341, 0.39, 0.457, 0.52, 0.586, 0.651, 0.721, 0.796, 0.858, 0.986, 1.244, 1.525, 1.271, 1.527, 1.486, 1.446 ]
};

// --- the chapter ------------------------------------------------------------------------------------

const C = /*@__PURE__*/ ( () => {

	const P = palette();
	return { high: P.c5, low: P.c3, lift: P.c2, drag: P.c1, wing: shade( P.c0, 0.8 ) };

} )();

export const figures = [
	{
		id: 'wing-front',
		title: 'Pressure ahead of the wing',
		text: 'The markers here are moved by nothing but pressure, which pushes each of them away from where it is <span class="naz-c5">high</span>, and the slider sets how strong the patch of high pressure in front of the <span class="naz-c0">wing</span> is, so that you can find the one strength at which the air neither runs straight through the solid nose nor is thrown back into the air arriving behind it.',
		controls: [ 'slider' ],
		build: ( container, a ) => idealFigure( container, [ a ], {
			label: 'Markers approaching a wing section, turned aside by a patch of high pressure ahead of its nose',
			params: { front: 0.25 },
			sliders: [ { key: 'front', label: 'Pressure ahead of the wing', min: 0, max: 2.2, color: C.high } ],
			caption: ( p ) => `${ percent( p.front ) } of the pressure the flow needs`
		} )
	},
	{
		id: 'wing-speed',
		title: 'Faster air needs more pressure',
		text: 'A second slider now sets the speed of the wind, and trying a few speeds shows that the <span class="naz-c5">pressure</span> needed to bring the air to rest at the nose, which is called the stagnation pressure, grows with the square of the speed, so that air arriving twice as fast must be met by four times the pressure.',
		controls: [ 'slider', 'slider' ],
		build: ( container, a, b ) => idealFigure( container, [ a, b ], {
			label: 'Markers at an adjustable speed meeting an adjustable patch of high pressure ahead of a wing section',
			params: { front: 1, speed: 1 },
			sliders: [ { key: 'front', label: 'Pressure ahead of the wing', min: 0, max: 2.2, color: C.high }, { key: 'speed', label: 'Speed of the wind', min: 0.4, max: 1.45, color: palette().ink } ],
			caption: ( p ) => `pressure ${ percent( p.front ) }, needed ${ percent( p.speed * p.speed ) }`
		} )
	},
	{
		id: 'wing-hill',
		title: 'A hill of pressure',
		text: 'With the strength set right, the <span class="naz-c5">high pressure</span> turns out to reach far ahead of the wing and to rise gradually towards the nose like a hill that the arriving air has to climb, which slows the air and turns it aside in good time, although above and below the wing the markers still fly apart and cross the paths of their neighbours.',
		build: ( container ) => idealFigure( container, [], {
			label: 'The patch of high pressure ahead of a wing section, spreading far upstream, with markers climbing it',
			params: { front: 1 },
			span: 4.2,
			cx: 0.05,
			gain: 7
		} )
	},
	{
		id: 'wing-sides',
		title: 'Pressure above and below',
		text: 'The slider now sets the pressure in the two regions above and below the wing, where raising it throws the markers even further out, while <span class="naz-c3">lowering it</span> below the pressure of the surrounding air draws them back to follow the surface, as long as it is not made so low that it pulls them into the wing.',
		controls: [ 'slider' ],
		build: ( container, a ) => idealFigure( container, [ a ], {
			label: 'Markers passing a wing section, drawn towards its surface by adjustable low pressure above and below it',
			params: { front: 1, sides: 0 },
			sliders: [ { key: 'sides', label: 'Suction above and below the wing', min: - 1, max: 2.2, color: C.low } ],
			caption: ( p ) => p.sides < - 0.005 ? `pressure raised by ${ percent( - p.sides ) } instead` : `${ percent( p.sides ) } of the suction the flow needs`
		} )
	},
	{
		id: 'wing-rear',
		title: 'Pressure behind the wing',
		text: 'The last missing piece is a second patch of <span class="naz-c5">high pressure</span> at the trailing edge, which the slider controls, and which keeps the air that slides off the upper and the lower surface from running into each other by turning both streams back into the direction of the wind.',
		controls: [ 'slider' ],
		build: ( container, a ) => idealFigure( container, [ a ], {
			label: 'Markers leaving a wing section, straightened by an adjustable patch of high pressure behind its trailing edge',
			params: { front: 1, sides: 1, rear: 0 },
			sliders: [ { key: 'rear', label: 'Pressure behind the wing', min: 0, max: 2.2, color: C.high } ],
			caption: ( p ) => `${ percent( p.rear ) } of the pressure the flow needs`
		} )
	},
	{
		id: 'wing-live',
		title: 'The flow finds its own pressure',
		text: 'Nature needs no sliders, because air that piles up raises the pressure and air that thins out lowers it until every region balances the flow around it, and this figure works that balance out by solving the equations of motion of a viscous fluid step by step from a sudden start, while you click or drag anywhere to drop <span class="naz-c1">markers</span> of your own into the flow.',
		build: ( container ) => flowFigure( container, [], {
			label: 'A simulation of air starting to flow past a symmetric wing section, coloured by pressure, with markers that can be dropped by clicking',
			drop: true,
			resettable: true
		} )
	},
	{
		id: 'wing-net',
		title: 'The push on the surface',
		text: 'Although the pressure is disturbed far from the wing, only the pressure right at its surface acts on it, pushing inwards where it is <span class="naz-c5">high</span> and pulling outwards where it is <span class="naz-c3">low</span>, as the small arrows show, and adding all of them up gives the single <span class="naz-c2">net force</span> of the air on the wing, which is drawn here twelve times larger than the small arrows would make it.',
		build: ( container ) => flowFigure( container, [], {
			label: 'Arrows of pressure all round the surface of a symmetric wing section and the small net force they add up to',
			rake: false,
			taps: 0.5,
			force: 'net',
			forceScale: 30,
			span: 2.5,
			cx: 0.5
		} )
	},
	{
		id: 'wing-parts',
		title: 'Lift and drag',
		text: 'The net force is always split into a part across the wind, called <span class="naz-c2">lift</span>, and a part along it, called <span class="naz-c1">drag</span>, and for this symmetric wing held straight into the wind the pull of the upper surface cancels that of the lower one exactly, so that there is no lift at all and only a little drag.',
		build: ( container ) => flowFigure( container, [], {
			label: 'The force of the air on a symmetric wing section split into lift, which is zero, and a small drag',
			rake: false,
			taps: 0.5,
			force: 'parts',
			forceScale: 30,
			span: 2.5,
			cx: 0.5
		} )
	},
	{
		id: 'wing-tilt',
		title: 'The angle of attack',
		text: 'The slider tilts the wing against the wind by an angle known as the <span class="naz-c0">angle of attack</span>, which is marked at the middle of the chord, and as soon as it is not zero the wind meets a shape that is no longer symmetric, the point of highest pressure slips to the underside of the nose, and the markers above the wing take a different path from those below it.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A symmetric wing section that can be tilted against the wind, with the pressure field and markers adapting to the tilt',
			sliders: [ ANGLE( - 8, 8 ) ],
			protractor: true,
			caption: angleCaption
		} )
	},
	{
		id: 'wing-lift',
		title: 'Lift from a tilted wing',
		text: 'With the surface arrows back, drawn smaller than before so that they fit, the tilted wing shows a strong <span class="naz-c3">pull</span> along its upper side and a <span class="naz-c5">push</span> below its nose, which add up to a <span class="naz-c2">lift</span> that points up when the nose is raised and down when it is lowered, together with a <span class="naz-c1">drag</span> that grows either way.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'Pressure arrows on a tilted symmetric wing section with the lift and drag they add up to',
			params: { angle: 5 },
			sliders: [ ANGLE( - 8, 8 ) ],
			rake: false,
			taps: 0.3,
			force: 'parts',
			forceScale: 2.6,
			protractor: true,
			span: 2.6,
			cx: 0.5,
			caption: angleCaption
		} )
	},
	{
		id: 'wing-curve',
		title: 'Lift against angle',
		text: 'Plotting the settled <span class="naz-c2">lift</span> against the angle of attack gives the curve on the right, on which the dot is the lift measured in the simulation at this moment, averaged over a little time so that you may have to wait for it to settle after moving the slider, and the curve is a straight line through zero whose two halves mirror each other because the wing is symmetric.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A tilting symmetric wing section beside a plot of its lift against the angle of attack, a straight line through zero',
			aspect: 2.2,
			params: { angle: 0 },
			sliders: [ ANGLE( - 8, 8 ) ],
			rake: false,
			taps: 0.26,
			protractor: true,
			span: 2.3,
			cx: 0.5,
			cy: - 0.08,
			plot: { curve: LIFT_SYMMETRIC, range: [ - 8, 8 ], limits: [ - 0.55, 0.55 ] },
			caption: angleCaption
		} )
	},
	{
		id: 'wing-stall',
		title: 'The stall',
		text: 'Raising the angle further does not buy lift for ever, because beyond about twelve degrees the pressure over the upper surface stops being steady, the <span class="naz-c2">lift</span> begins to swing between the limits shown by the pale band instead of holding a value, and its average climbs ever more slowly while the drag soars, which is the condition known as a stall.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A symmetric wing section tilted up to twenty degrees beside a plot of its lift, which becomes unsteady beyond about twelve degrees',
			aspect: 2.2,
			params: { angle: 4 },
			sliders: [ ANGLE( 0, 20 ) ],
			rake: false,
			taps: 0.2,
			protractor: true,
			span: 2.3,
			cx: 0.5,
			cy: - 0.08,
			plot: { curve: LIFT_SYMMETRIC, range: [ 0, 20 ], limits: [ - 0.15, 1.7 ] },
			caption: angleCaption
		} )
	},
	{
		id: 'wing-separation',
		title: 'Separated flow',
		text: 'Velocity arrows and markers show what has happened above the stalled wing, where the main stream no longer follows the surface but breaks away from it near the nose, leaving a region of slow air that rolls up into eddies which grow, are shed and drift off downstream, and you can click there to drop <span class="naz-c1">markers</span> and watch them being caught and carried round.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'Velocity arrows and markers round a stalled wing section, with eddies forming above it and drifting downstream',
			params: { angle: 18 },
			sliders: [ ANGLE( 0, 20 ) ],
			arrows: true,
			drop: true,
			protractor: true,
			span: 3.3,
			cx: 0.75,
			caption: angleCaption
		} )
	}
];
