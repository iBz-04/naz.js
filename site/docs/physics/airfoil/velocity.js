// Velocity: the random motion of molecules, how it averages into the velocity of the air, and
// how that velocity depends on who measures it.
import { BufferGeometry, BufferAttribute, Points, ShaderMaterial, Color, Vector2, DynamicDrawUsage, Group } from 'naz.js';
import { Figure, palette, withAlpha, shade, label, labelSize, arrowPath, circle, smoothstep, fadeWindow, clamp, lerp } from 'naz.js/explain';
import { ParticleGas, AirfoilFlow } from 'naz.js/explain/sim';
import { stage, callout } from '../../common.js';

// --- small shared helpers ------------------------------------------------------------------------

const DASH = [ 5, 4 ], DOTS = [ 1.5, 3.5 ];

/**
 * A repeatable random number generator, so that every visit starts from the same gas.
 *
 * @param {number} seed
 * @return {function():number} Values from 0 up to 1.
 */
function seeded( seed ) {

	let a = seed >>> 0;
	return () => {

		a = ( a + 0x6D2B79F5 ) >>> 0;
		let t = a;
		t = Math.imul( t ^ ( t >>> 15 ), t | 1 );
		t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 );
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

}

/**
 * Where a point of an object lands under an orthographic camera that looks down −z, without
 * allocating: `out.x`, `out.y` are CSS pixels and `out.z` grows towards the viewer.
 *
 * @param {Object3D} object - Its `matrixWorld` must be current.
 * @param {OrthographicCamera} camera
 * @param {number} w - Width of the area the scene is drawn in.
 * @param {number} h
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {{x: number, y: number, z: number}} out
 * @return {{x: number, y: number, z: number}}
 */
function toScreen( object, camera, w, h, x, y, z, out ) {

	const e = object.matrixWorld.elements;
	const wx = e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ], wy = e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ];
	out.x = ( wx - camera.left ) / ( camera.right - camera.left ) * w;
	out.y = ( camera.top - wy ) / ( camera.top - camera.bottom ) * h;
	out.z = e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ];
	return out;

}

const _head = { width: 3, headWidth: 12, headLength: 12 };

/**
 * A filled arrow whose head shrinks with it, so that a short arrow stays an arrow, with an
 * optional outline that keeps it readable over a busy background.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=3] - Shaft width, px.
 * @param {?string} [outline=null]
 * @param {number} [alpha=1]
 */
function vector( ctx, x0, y0, x1, y1, color, width = 3, outline = null, alpha = 1 ) {

	const len = Math.hypot( x1 - x0, y1 - y0 );
	if ( len < 0.75 || alpha <= 0 ) return;
	const k = Math.min( 1, len / ( width * 7 ) );
	_head.width = width * ( 0.45 + 0.55 * k );
	_head.headWidth = width * 3.6 * ( 0.35 + 0.65 * k );
	_head.headLength = width * 4 * k;
	ctx.globalAlpha = alpha;
	arrowPath( ctx, x0, y0, x1, y1, _head );
	if ( outline ) {

		ctx.lineWidth = 2.5;
		ctx.strokeStyle = outline;
		ctx.stroke();

	}

	ctx.fillStyle = color;
	ctx.fill();
	ctx.globalAlpha = 1;

}

// --- molecules -------------------------------------------------------------------------------------

/**
 * Many equal spheres drawn as lit point sprites. Each has a 0 to 1 `mark`: unmarked spheres take
 * the base colour and may be translucent, marked ones take the second colour, are opaque, a
 * little larger and drawn over the rest, so that a few chosen molecules stay visible in a crowd.
 *
 * @param {number} count
 * @param {Object} o
 * @param {number} o.radius - In scene units.
 * @param {string} o.color
 * @param {string} o.markColor
 * @param {string} o.paper - The page's colour, which distant spheres fade towards.
 * @param {number} [o.alpha=1] - Opacity of the unmarked spheres.
 * @return {Group} With `update( positions, marks )`, both flat arrays (three values per position).
 */
function moleculeCloud( count, { radius, color, markColor, paper, alpha = 1 } ) {

	const geometry = new BufferGeometry();
	const pos = new BufferAttribute( new Float32Array( count * 3 ), 3 ).setUsage( DynamicDrawUsage );
	const mark = new BufferAttribute( new Float32Array( count ), 1 ).setUsage( DynamicDrawUsage );
	geometry.setAttribute( 'position', pos );
	geometry.setAttribute( 'mark', mark );

	const material = ( marked ) => {

		const m = new ShaderMaterial( {
			uniforms: {
				uRadius: { value: radius },
				uColor: { value: new Color( marked ? markColor : color ) },
				uAlpha: { value: marked ? 1 : alpha },
				uMarked: { value: marked ? 1 : 0 },
				uPaper: { value: new Color( paper ) },
				resolution: { value: new Vector2( 1, 1 ) }
			},
			vertexShader: /* glsl */`
				attribute float mark;
				uniform float uRadius;
				uniform float uMarked;
				uniform vec2 resolution;
				varying float vNear;
				void main() {
					vec4 mv = modelViewMatrix * vec4( position, 1.0 );
					gl_Position = projectionMatrix * mv;
					vNear = smoothstep( - 1.75, 1.75, ( modelMatrix * vec4( position, 1.0 ) ).z ); // 0 at the back of the box, 1 at the front
					float pxPerUnit = projectionMatrix[ 1 ][ 1 ] * 0.5 * resolution.y / gl_Position.w;
					gl_PointSize = max( 2.0, 2.0 * uRadius * pxPerUnit * ( 1.0 + 0.5 * uMarked ) );
					// each of the two passes keeps its own spheres and throws the others off screen
					if ( ( mark > 0.5 ) != ( uMarked > 0.5 ) ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
				}
			`,
			fragmentShader: /* glsl */`
				uniform vec3 uColor;
				uniform float uAlpha;
				uniform float uMarked;
				uniform vec3 uPaper;
				varying float vNear;
				void main() {
					vec2 p = gl_PointCoord * 2.0 - 1.0;
					float r2 = dot( p, p );
					float w = fwidth( r2 );
					float a = ( 1.0 - smoothstep( 1.0 - w, 1.0, r2 ) ) * uAlpha;
					if ( a <= 0.0 ) discard;
					vec3 n = vec3( p.x, - p.y, sqrt( max( 0.0, 1.0 - r2 ) ) );
					float d = max( 0.0, dot( n, normalize( vec3( - 0.5, 0.62, 0.6 ) ) ) );
					vec3 c = uColor * ( 0.42 + 0.72 * d ) + 0.22 * pow( d, 14.0 );
					c = mix( uPaper, c, mix( 0.5, 0.82, uMarked ) + mix( 0.5, 0.18, uMarked ) * vNear ); // spheres farther back sink into the page
					gl_FragColor = vec4( c, 1.0 );
					#include <colorspace_fragment>
					gl_FragColor.rgb *= a;
					gl_FragColor.a = a;
				}
			`,
			transparent: true, // the soft rim of each sprite blends with what lies behind it
			depthWrite: marked || alpha >= 1,
			premultipliedAlpha: true
		} );
		m.userData.nazResolution = true;
		return m;

	};

	const group = new Group();
	for ( const marked of [ false, true ] ) {

		const points = new Points( geometry, material( marked ) );
		points.frustumCulled = false;
		points.renderOrder = marked ? 1 : 0;
		group.add( points );

	}

	group.update = ( positions, marks ) => {

		pos.array.set( positions );
		pos.needsUpdate = true;
		mark.array.set( marks );
		mark.needsUpdate = true;

	};

	return group;

}

const BOX_EDGES = [ 0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7 ];
const _corners = new Float32Array( 24 ), _c = { x: 0, y: 0, z: 0 };

/**
 * Strokes the edges of a cube centred on the origin. The three edges that meet at the corner
 * farthest from the viewer are the hidden ones: pass `back` true to draw only those (before the
 * contents are rendered) and false to draw the other nine (after).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object3D} root
 * @param {OrthographicCamera} camera
 * @param {number} w
 * @param {number} h
 * @param {number} half - Half the cube's side.
 * @param {?boolean} back - null draws all twelve.
 * @param {string} color
 * @param {number} width
 * @param {Array<number>} dash
 */
function cubeEdges( ctx, root, camera, w, h, half, back, color, width, dash ) {

	let far = 0;
	for ( let k = 0; k < 8; k ++ ) {

		toScreen( root, camera, w, h, k & 1 ? half : - half, k & 2 ? half : - half, k & 4 ? half : - half, _c );
		_corners[ k * 3 ] = _c.x;
		_corners[ k * 3 + 1 ] = _c.y;
		_corners[ k * 3 + 2 ] = _c.z;
		if ( _c.z < _corners[ far * 3 + 2 ] ) far = k;

	}

	ctx.beginPath();
	for ( let e = 0; e < 24; e += 2 ) {

		const a = BOX_EDGES[ e ], b = BOX_EDGES[ e + 1 ];
		if ( back !== null && ( a === far || b === far ) !== back ) continue;
		ctx.moveTo( _corners[ a * 3 ], _corners[ a * 3 + 1 ] );
		ctx.lineTo( _corners[ b * 3 ], _corners[ b * 3 + 1 ] );

	}

	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.setLineDash( dash );
	ctx.stroke();
	ctx.setLineDash( [] );

}

const THERMAL = 500; // metres per second that the gas's unit of speed stands for, roughly the speed of air molecules
const WIND = 0.12; // the strongest wind, as a fraction of that speed
const KMH = 3.6;

/**
 * A figure of a hard-sphere gas in a cube that can be turned, with the variations the chapter
 * needs: marked molecules that carry velocity arrows, a box that averages the velocities of the
 * molecules inside it, and a wind.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.description - Accessible description.
 * @param {number} o.seed
 * @param {boolean} [o.faded=false] - Draw the crowd pale and translucent.
 * @param {number} [o.tracked=0] - How many molecules carry an arrow.
 * @param {boolean} [o.parcel=false] - Show the averaging box.
 * @param {boolean} [o.windy=false] - Add a wind along x.
 * @param {HTMLElement} o.time - Slider slots.
 * @param {HTMLElement} [o.wind]
 * @param {HTMLElement} [o.size]
 * @return {Figure}
 */
function gasFigure( container, { description, seed, faded = false, tracked = 0, parcel = false, windy = false, time, wind, size } ) {

	const P = palette(), N = 2000, R = 0.02;
	const gas = new ParticleGas( { count: N, radius: R, boundary: [ 'periodic', 'periodic', 'periodic' ], speed: 1, random: seeded( seed ) } );
	const cloud = moleculeCloud( N, { radius: R, color: faded ? '#9AA0A6' : '#5B6168', markColor: P.c5, paper: P.paper, alpha: faded ? 0.3 : 1 } );
	const marks = new Float32Array( N );
	const { scene, root, camera, control, frame } = stage( { euler: [ 0.42, - 0.55, 0 ] } );
	root.add( cloud );
	const view = { width: 1, height: 1 }, a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
	const mean = [ 0, 0, 0 ], hidden = withAlpha( P.ink, 0.32 ), edge = withAlpha( P.ink, 0.42 );
	const countLabel = { color: P.c5, size: 18 }, windLabel = { color: P.c3, size: 18 };
	let applied = 0, inside = 0, insideShown = - 1, insideText = '', windText = '', windShown = - 1;

	// a wind is the same velocity added to every molecule, which the periodic box carries without end
	function blow( f ) {

		const target = windy ? f.params.wind * WIND : 0;
		if ( target === applied ) return;
		const v = gas.velocity;
		for ( let i = 0; i < N; i ++ ) v[ i * 3 ] += target - applied;
		applied = target;

	}

	const fig = new Figure( container, {
		aspect: 1.2,
		animated: true,
		control,
		label: description,
		params: { time: 0.5, wind: 0.5, size: 0.4 },
		fixedStep: 1 / 120,
		step( f, h ) {

			blow( f );
			gas.step( h * 2 * f.params.time * f.params.time );

		},
		draw( f, ctx ) {

			blow( f );
			const W = f.width, foot = parcel || windy ? labelSize( 18 ) * 1.7 : 0, H = f.height - foot;
			view.width = W;
			view.height = H;
			frame( view, 1.82 );

			const x = gas.position, v = gas.velocity, half = lerp( 0.25, 0.85, f.params.size );
			marks.fill( 0 );
			for ( let i = 0; i < tracked; i ++ ) marks[ i ] = 1;
			if ( parcel ) {

				inside = 0;
				mean[ 0 ] = mean[ 1 ] = mean[ 2 ] = 0;
				for ( let i = 0; i < N; i ++ ) {

					const k = i * 3;
					if ( Math.abs( x[ k ] ) > half || Math.abs( x[ k + 1 ] ) > half || Math.abs( x[ k + 2 ] ) > half ) continue;
					marks[ i ] = 1;
					inside ++;
					mean[ 0 ] += v[ k ];
					mean[ 1 ] += v[ k + 1 ];
					mean[ 2 ] += v[ k + 2 ];

				}

			}

			cloud.update( x, marks );
			cubeEdges( ctx, root, camera, W, H, 1, true, hidden, 1.2, DASH );
			f.renderScene( scene, camera, 0, 0, W, H );
			cubeEdges( ctx, root, camera, W, H, 1, false, edge, 1.2, DASH );

			// each marked molecule's velocity, fading where the molecule leaves one face to return through the opposite one
			const unit = H / ( camera.top - camera.bottom );
			for ( let i = 0; i < tracked; i ++ ) {

				const k = i * 3, edge = 1 - Math.max( Math.abs( x[ k ] ), Math.abs( x[ k + 1 ] ), Math.abs( x[ k + 2 ] ) );
				toScreen( root, camera, W, H, x[ k ], x[ k + 1 ], x[ k + 2 ], a );
				toScreen( root, camera, W, H, x[ k ] + v[ k ] * 0.26, x[ k + 1 ] + v[ k + 1 ] * 0.26, x[ k + 2 ] + v[ k + 2 ] * 0.26, b );
				vector( ctx, a.x, a.y, b.x, b.y, P.c5, Math.max( 1.6, unit * 0.014 ), null, smoothstep( 0, 0.12, edge ) );

			}

			if ( parcel ) {

				cubeEdges( ctx, root, camera, W, H, half, null, P.c5, 1.6, DOTS );
				const s = 6 / Math.max( 1, inside );
				toScreen( root, camera, W, H, 0, 0, 0, a );
				toScreen( root, camera, W, H, mean[ 0 ] * s, mean[ 1 ] * s, mean[ 2 ] * s, b );
				vector( ctx, a.x, a.y, b.x, b.y, P.c2, Math.max( 3.5, unit * 0.036 ), P.paper );
				circle( ctx, a.x, a.y, Math.max( 2.5, unit * 0.024 ), P.c2, P.paper, 1.5 );

			}

			const ly = f.height - foot * 0.55;
			countLabel.size = windLabel.size = labelSize( 18 );
			if ( parcel ) {

				if ( inside !== insideShown ) {

					insideShown = inside;
					insideText = `${ inside } molecules`;

				}

				label( ctx, insideText, windy ? W * 0.72 : W / 2, ly, countLabel );

			}

			if ( windy ) {

				const kmh = Math.round( applied * THERMAL * KMH );
				if ( kmh !== windShown ) {

					windShown = kmh;
					windText = `wind ${ kmh } km/h`;

				}

				label( ctx, windText, parcel ? W * 0.28 : W / 2, ly, windLabel );

			}

		}
	} );

	fig.slider( time, 'time', { label: 'Speed of time', color: P.muted, format: ( t ) => `${ ( 2 * t * t ).toFixed( 2 ) } times` } );
	if ( wind ) fig.slider( wind, 'wind', { label: 'Wind', color: P.c3, format: ( t ) => `${ Math.round( t * WIND * THERMAL * KMH ) } kilometres per hour` } );
	if ( size ) fig.slider( size, 'size', { label: 'Size of the averaging box', color: P.c5 } );
	return fig;

}

// --- averaging three velocities ------------------------------------------------------------------------

/** The figure that adds three velocity arrows head to tail and divides the sum by three. */
function averageFigure( container, stepEl ) {

	const P = palette();
	// tails where the molecules are, and the velocities, in a 100 by 44 frame whose bottom edge is at 7.5, with y upwards
	const tails = [ 17, 30, 47, 46, 76, 34 ], vels = [ 18, 12, 15, - 10, - 6, - 15 ], colors = [ P.c5, P.c0, P.c3 ];
	const chain = [ 37, 26, 55, 38, 70, 28 ], end = [ 64, 13 ];
	const shown = [ - 1, 0.14, 0.1, 0.44, 0.4, 0.78, 0.74, 2 ]; // the span of the slider over which each caption is shown
	const captions = [ 'the velocities of three molecules', 'placed head to tail', 'the first tail joined to the last head', 'a third of that sum is the average' ];
	const fig = new Figure( container, {
		aspect: 1.9,
		label: 'Three velocity arrows are moved head to tail, their sum is drawn and then shortened to a third to give the average',
		params: { t: 0 },
		draw( f, ctx ) {

			const W = f.width, H = f.height, t = f.params.t, foot = labelSize( 18 ) * 2;
			const s = Math.min( W / 100, ( H - foot ) / 44 ), ox = ( W - 100 * s ) / 2, oy = ( H - foot + 44 * s ) / 2;
			const X = ( x ) => ox + x * s, Y = ( y ) => oy - ( y - 7.5 ) * s; // this figure repaints only when its slider moves
			const move = smoothstep( 0.06, 0.3, t ), grow = smoothstep( 0.38, 0.6, t ), shrink = smoothstep( 0.72, 0.94, t );
			const dim = 1 - 0.72 * smoothstep( 0.6, 0.72, t ), w = Math.max( 3, s * 1.5 );

			for ( let i = 0; i < 3; i ++ ) {

				const x = lerp( tails[ i * 2 ], chain[ i * 2 ], move ), y = lerp( tails[ i * 2 + 1 ], chain[ i * 2 + 1 ], move );
				vector( ctx, X( x ), Y( y ), X( x + vels[ i * 2 ] ), Y( y + vels[ i * 2 + 1 ] ), colors[ i ], w, null, dim );
				ctx.globalAlpha = 1 - smoothstep( 0.04, 0.2, t );
				circle( ctx, X( x ), Y( y ), s * 2.6, '#5B6168', P.ink, 1.2 );
				circle( ctx, X( x ) - s * 0.8, Y( y ) - s * 0.9, s * 0.8, 'rgba(255,255,255,0.35)' );
				ctx.globalAlpha = 1;

			}

			if ( grow > 0 ) {

				const k = grow * ( 1 - shrink * 2 / 3 );
				vector( ctx, X( chain[ 0 ] ), Y( chain[ 1 ] ), X( lerp( chain[ 0 ], end[ 0 ], k ) ), Y( lerp( chain[ 1 ], end[ 1 ], k ) ), P.c2, w * 1.25, P.paper );

			}

			for ( let i = 0; i < 4; i ++ ) {

				label( ctx, captions[ i ], W / 2, H - foot * 0.5, { color: P.text, size: labelSize( 18 ), alpha: fadeWindow( t, shown[ i * 2 ], shown[ i * 2 + 1 ], 0.08 ) } );

			}

		}
	} );
	fig.slider( stepEl, 't', { label: 'Steps of the average', color: P.c2 } );
	return fig;

}

// --- the road, the sky and what moves through them -----------------------------------------------------

/**
 * The outline of a wing section from the classic four-digit series, as a closed polygon that
 * starts at the trailing edge, runs forward over the top to the nose and back underneath.
 *
 * @param {number} camber - Greatest camber as a fraction of the chord.
 * @param {number} at - Where along the chord that camber lies.
 * @param {number} thickness - Greatest thickness as a fraction of the chord.
 * @param {number} [n=40] - Points per side.
 * @return {Array<number>} Flat [ x0, y0, x1, y1, … ] with the chord from x = 0 to 1.
 */
function wingSection( camber, at, thickness, n = 40 ) {

	const out = [];
	for ( let k = 0; k < 2 * n; k ++ ) {

		const upper = k < n, x = 0.5 * ( 1 + Math.cos( Math.PI * ( upper ? k : 2 * n - k ) / n ) );
		const t = 5 * thickness * ( 0.2969 * Math.sqrt( x ) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4 );
		const fore = x < at;
		const yc = camber * ( fore ? ( 2 * at * x - x * x ) / ( at * at ) : ( 1 - 2 * at + 2 * at * x - x * x ) / ( ( 1 - at ) ** 2 ) );
		const slope = Math.atan( 2 * camber * ( at - x ) / ( fore ? at * at : ( 1 - at ) ** 2 ) );
		out.push( x - ( upper ? 1 : - 1 ) * t * Math.sin( slope ), yc + ( upper ? 1 : - 1 ) * t * Math.cos( slope ) );

	}

	return out;

}

let _art = null;

/**
 * The outlines of the car, the aeroplane and a bird, as paths in metres with y upwards, and the
 * colours they are painted in. Built on first use and shared by every figure.
 *
 * @return {Object<string, Path2D|string>}
 */
function art() {

	if ( _art ) return _art;
	const P = palette(), A = _art = {};
	const path = ( d ) => new Path2D( d );

	// the car is a saloon 4.75 m long on a 2.85 m wheelbase, facing left, its wheels on y = 0
	const body = A.carBody = new Path2D();
	body.moveTo( - 2.28, 0.2 );
	body.bezierCurveTo( - 2.38, 0.24, - 2.4, 0.4, - 2.37, 0.52 ); // bumper
	body.bezierCurveTo( - 2.36, 0.62, - 2.3, 0.7, - 2.18, 0.74 ); // nose
	body.bezierCurveTo( - 1.8, 0.84, - 1.35, 0.9, - 1.02, 0.93 ); // bonnet
	body.bezierCurveTo( - 0.72, 1.14, - 0.45, 1.34, - 0.12, 1.4 ); // windscreen
	body.bezierCurveTo( 0.2, 1.45, 0.62, 1.45, 0.92, 1.38 ); // roof
	body.bezierCurveTo( 1.25, 1.28, 1.52, 1.12, 1.78, 1.03 ); // rear window
	body.bezierCurveTo( 1.95, 1, 2.15, 1, 2.28, 0.98 ); // boot lid
	body.bezierCurveTo( 2.36, 0.94, 2.38, 0.8, 2.37, 0.66 ); // tail
	body.bezierCurveTo( 2.37, 0.5, 2.36, 0.34, 2.26, 0.24 ); // rear bumper
	body.lineTo( 1.8, 0.2 );
	body.arc( 1.4, 0.335, 0.42, - 0.327, Math.PI + 0.327 ); // rear wheel arch
	body.lineTo( - 1.05, 0.2 );
	body.arc( - 1.45, 0.335, 0.42, - 0.327, Math.PI + 0.327 ); // front wheel arch
	body.closePath();
	A.carGlass = path( 'M-0.86 0.97 C-0.62 1.1 -0.4 1.26 -0.12 1.33 L0.24 1.36 L0.24 0.97 Z M0.34 0.97 L0.34 1.362 C0.55 1.37 0.75 1.36 0.9 1.32 C1.02 1.28 1.12 1.22 1.2 1.17 L1.14 0.97 Z M1.25 0.98 L1.3 1.13 C1.38 1.09 1.46 1.05 1.53 1.02 L1.49 0.985 Z' );
	A.carLines = path( 'M-0.9 0.95 C-0.98 0.75 -1 0.5 -0.96 0.3 M0.29 0.96 L0.29 0.27 M1.19 0.97 C1.2 0.8 1.12 0.72 1.05 0.62 C1 0.52 0.97 0.42 0.97 0.28 M-0.99 0.28 L0.97 0.27 M0.02 0.87 L0.2 0.87 M0.92 0.87 L1.1 0.87' );
	A.carCrease = path( 'M-2.1 0.74 C-1 0.84 1 0.9 2.3 0.9' );
	A.carHead = path( 'M-2.34 0.6 C-2.3 0.68 -2.2 0.72 -2.02 0.76 L-1.98 0.7 C-2.1 0.66 -2.2 0.62 -2.34 0.6 Z' );
	A.carTail = path( 'M2.37 0.72 L2.36 0.9 C2.3 0.95 2.15 0.96 2.02 0.95 L2.06 0.88 C2.2 0.86 2.3 0.8 2.37 0.72 Z' );
	A.carIntake = path( 'M-2.38 0.33 L-2.14 0.31 L-2.1 0.43 L-2.375 0.45 Z' );
	A.carMirror = path( 'M-0.93 0.99 C-0.93 1.06 -0.78 1.07 -0.76 1.02 C-0.75 0.97 -0.92 0.95 -0.93 0.99 Z' );
	// the gaps between the five spokes of a wheel centred on the origin
	const gaps = A.wheelGaps = new Path2D();
	for ( let k = 0; k < 5; k ++ ) {

		const a0 = k * Math.PI * 0.4 + 0.2, a1 = ( k + 1 ) * Math.PI * 0.4 - 0.2;
		gaps.moveTo( 0.075 * Math.cos( a0 + 0.25 ), 0.075 * Math.sin( a0 + 0.25 ) );
		gaps.arc( 0, 0, 0.19, a0, a1 );
		gaps.arc( 0, 0, 0.075, a1 - 0.25, a0 + 0.25, true );
		gaps.closePath();

	}

	// a low-wing four-seater 7.2 m long, facing left, drawn about the middle of its cabin
	A.planeBody = path( 'M-3.02 0.3 C-2.6 0.44 -2.1 0.5 -1.72 0.53 C-1.5 0.78 -1.3 0.98 -1 1.02 C-0.55 1.07 -0.05 1.03 0.35 0.92 C1.2 0.72 2 0.6 2.4 0.56 C2.62 0.6 2.75 0.8 2.9 1.05 L3.3 1.72 C3.36 1.8 3.62 1.8 3.78 1.76 L3.7 0.5 C3.72 0.36 3.66 0.24 3.55 0.2 C2.6 0.02 1.4 -0.28 0.6 -0.42 C-0.4 -0.55 -1.6 -0.55 -2.3 -0.42 C-2.7 -0.36 -2.95 -0.22 -3.02 -0.08 Z' );
	A.planeSpinner = path( 'M-3.02 0.3 C-3.2 0.27 -3.36 0.17 -3.37 0.11 C-3.36 0.05 -3.2 -0.05 -3.02 -0.08 Z' );
	A.planeGlass = path( 'M-1.63 0.58 C-1.45 0.78 -1.28 0.93 -1.08 0.96 L-1.1 0.58 Z M-0.98 0.58 L-0.96 0.975 C-0.7 1 -0.45 1 -0.2 0.98 L-0.2 0.58 Z M-0.08 0.58 L-0.08 0.97 C0.1 0.95 0.25 0.92 0.36 0.88 L0.72 0.58 Z' );
	A.planeLines = path( 'M3.42 1.78 L3.36 0.3 M-2.02 0.5 L-2.02 -0.47 M-1.04 0.52 C-1.06 0.2 -1.04 -0.1 -0.98 -0.22 M-0.14 0.52 L-0.14 -0.2' );
	A.planeTail = path( 'M2.86 0.4 C3.1 0.47 3.6 0.46 3.98 0.41 C3.6 0.35 3.1 0.34 2.86 0.4 Z' );
	A.planeStripe = path( 'M-2.95 0.06 C-1.5 0.2 1.5 0.22 3.56 0.3' );
	// the wing is cut where it meets the body: a 1.6 m chord set at two degrees
	const wing = A.planeWing = new Path2D(), sec = wingSection( 0.03, 0.4, 0.15 ), ca = Math.cos( 0.035 ), sa = Math.sin( 0.035 );
	for ( let k = 0; k < sec.length; k += 2 ) {

		const x = sec[ k ] * 1.6, y = sec[ k + 1 ] * 1.6, X = - 1.42 + x * ca + y * sa, Y = - 0.27 - x * sa + y * ca;
		k === 0 ? wing.moveTo( X, Y ) : wing.lineTo( X, Y );

	}

	wing.closePath();
	A.planeFairing = path( 'M-1.62 -0.3 C-1.5 -0.02 -0.6 0.06 0.3 -0.16 C0.5 -0.22 0.5 -0.44 0.3 -0.46 L-1.4 -0.5 C-1.6 -0.48 -1.68 -0.4 -1.62 -0.3 Z' );
	A.bird = path( 'M-0.05 0.3 C-0.12 0.3 -0.13 0.22 -0.08 0.2 C-0.12 0.12 -0.08 0.02 0 0 L0.16 -0.12 L0.19 -0.09 L0.07 0.04 C0.08 0.14 0.05 0.24 0 0.27 C-0.01 0.3 -0.03 0.31 -0.05 0.3 Z M-0.12 0.26 L-0.17 0.24 L-0.11 0.23 Z' );

	A.car = P.c3;
	A.carInk = shade( P.c3, 0.42 );
	A.carShade = shade( P.c3, 0.78 );
	A.wing = P.c0;
	A.wingInk = shade( P.c0, 0.45 );
	return A;

}

const _name = { size: 15, color: '', align: 'left', haloColor: 'rgba(255,255,255,0.75)' };
const SKY = [ '#A8D0E8', '#E4F0F7' ], HIGH_SKY = [ '#7DB7DD', '#D6E9F4' ];

/**
 * Starts a panel: clips to a rounded rectangle and fills it with sky. Call `endPanel` when done.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px
 * @param {number} py
 * @param {number} pw
 * @param {number} ph
 * @param {Array<string>} sky - Colours at the top and the bottom.
 */
function beginPanel( ctx, px, py, pw, ph, sky ) {

	ctx.save();
	ctx.beginPath();
	ctx.roundRect( px, py, pw, ph, 8 );
	ctx.clip();
	const g = ctx.createLinearGradient( 0, py, 0, py + ph );
	g.addColorStop( 0, sky[ 0 ] );
	g.addColorStop( 1, sky[ 1 ] );
	ctx.fillStyle = g;
	ctx.fillRect( px, py, pw, ph );

}

/** Ends a panel begun with `beginPanel`, optionally naming it in its top left corner. */
function endPanel( ctx, px, py, pw, ph, name ) {

	ctx.restore();
	ctx.beginPath();
	ctx.roundRect( px + 0.5, py + 0.5, pw - 1, ph - 1, 8 );
	ctx.strokeStyle = 'rgba(0,0,0,0.14)';
	ctx.lineWidth = 1;
	ctx.stroke();
	if ( name ) {

		_name.size = labelSize( 15 );
		_name.color = palette().text;
		label( ctx, name, px + 12, py + 8 + _name.size / 2, _name );

	}


}

/** Lightens what has been painted in a panel so far, so that what is drawn next stands out. */
function wash( ctx, px, py, pw, ph, veil ) {

	ctx.fillStyle = veil;
	ctx.fillRect( px, py, pw, ph );

}

/**
 * Dashed squares that mark parcels of air, one every `gap` metres.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px - Left of the panel.
 * @param {number} pw
 * @param {number} s - Pixels per metre.
 * @param {number} cam - World x at the middle of the panel.
 * @param {number} y - Screen y of the squares' centres.
 * @param {number} gap
 * @param {number} shift - How far the air has moved, metres.
 */
function parcels( ctx, px, pw, s, cam, y, gap, shift ) {

	const half = pw / s / 2 + 1, size = 0.9 * s;
	ctx.strokeStyle = 'rgba(60,75,90,0.75)';
	ctx.lineWidth = 1.3;
	ctx.setLineDash( DASH );
	for ( let k = Math.floor( ( cam - shift - half ) / gap ); k <= Math.ceil( ( cam - shift + half ) / gap ); k ++ ) {

		const x = px + pw / 2 + ( k * gap + gap / 2 + shift - cam ) * s;
		ctx.strokeRect( x - size / 2, y - size / 2, size, size );

	}

	ctx.setLineDash( [] );

}

const SPAN = 9, BIRDS = [ 0.2, 0.26, - 1, 0.55, - 1, - 1, 0.68, 0.74, 0.8 ]; // metres between poles; where birds sit along each of three spans

/**
 * A road seen from the side with grass behind it, poles carrying a sagging wire and birds on
 * the wire, repeating for ever.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px - The panel.
 * @param {number} py
 * @param {number} pw
 * @param {number} ph
 * @param {number} s - Pixels per metre.
 * @param {number} cam - World x at the middle of the panel.
 * @return {number} Screen y of the road surface where wheels stand.
 */
function roadScene( ctx, px, py, pw, ph, s, cam ) {

	const A = art(), gy = py + ph - 0.62 * s, mid = px + pw / 2, half = pw / s / 2 + 1;
	// grass with a gently rolling top
	ctx.beginPath();
	ctx.moveTo( px, gy );
	for ( let x = px; x <= px + pw + 6; x += 6 ) {

		const w = ( x - mid ) / s + cam;
		ctx.lineTo( x, gy - ( 0.5 + 0.14 * Math.sin( w * 0.233 ) + 0.05 * Math.sin( w * 0.698 + 1 ) ) * s );

	}

	ctx.lineTo( px + pw, gy );
	ctx.closePath();
	ctx.fillStyle = '#8FB05A';
	ctx.fill();
	ctx.strokeStyle = '#6F8F3E';
	ctx.lineWidth = 1.2;
	ctx.stroke();
	// the road, with its centre line
	ctx.fillStyle = '#5E5F63';
	ctx.fillRect( px, gy - 0.16 * s, pw, ph );
	ctx.fillStyle = '#48494C';
	ctx.fillRect( px, gy - 0.16 * s, pw, 1.2 );
	ctx.fillStyle = '#E6B740';
	for ( let k = Math.floor( ( cam - half ) / 3 ); k <= Math.ceil( ( cam + half ) / 3 ); k ++ ) ctx.fillRect( mid + ( k * 3 - cam ) * s, gy + 0.3 * s, 1.5 * s, Math.max( 1.5, 0.07 * s ) );

	// poles, wire and birds
	const top = gy - 4.25 * s;
	ctx.lineWidth = 1.3;
	for ( let k = Math.floor( ( cam - half ) / SPAN ) - 1; k <= Math.ceil( ( cam + half ) / SPAN ); k ++ ) {

		const x0 = mid + ( k * SPAN - cam ) * s, x1 = x0 + SPAN * s, sag = 0.55 * s;
		ctx.beginPath();
		ctx.moveTo( x0, top );
		ctx.quadraticCurveTo( ( x0 + x1 ) / 2, top + 2 * sag, x1, top );
		ctx.strokeStyle = '#4A4A4A';
		ctx.stroke();
		for ( let b = 0; b < 3; b ++ ) {

			const u = BIRDS[ ( ( k % 3 ) + 3 ) % 3 * 3 + b ];
			if ( u < 0 ) continue;
			ctx.save();
			ctx.translate( x0 + u * SPAN * s, top + 4 * u * ( 1 - u ) * sag );
			ctx.scale( ( k + b ) % 2 ? s : - s, - s );
			ctx.fillStyle = '#26262A';
			ctx.fill( A.bird );
			ctx.restore();

		}

		ctx.fillStyle = '#8C6244';
		ctx.strokeStyle = '#5A3C28';
		ctx.beginPath();
		ctx.rect( x0 - 0.1 * s, top - 0.2 * s, 0.2 * s, 4.29 * s );
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = '#6E7074';
		ctx.fillRect( x0 - 0.07 * s, top - 0.06 * s, 0.14 * s, 0.14 * s );

	}

	return gy;

}

/**
 * Distant hills along the bottom of a sky panel, so that flight over the ground can be told
 * from air blowing past.
 */
function hills( ctx, px, py, pw, ph, s, cam ) {

	const mid = px + pw / 2, base = py + ph;
	for ( let layer = 0; layer < 2; layer ++ ) {

		ctx.beginPath();
		ctx.moveTo( px, base );
		for ( let x = px; x <= px + pw + 6; x += 6 ) {

			const w = ( x - mid ) / s + cam;
			const h = layer === 0 ? 0.95 + 0.3 * Math.sin( w * 0.157 + 2 ) + 0.12 * Math.sin( w * 0.471 ) : 0.5 + 0.2 * Math.sin( w * 0.314 + 0.6 ) + 0.07 * Math.sin( w * 0.785 + 2 );
			ctx.lineTo( x, base - h * s );

		}

		ctx.lineTo( px + pw, base );
		ctx.closePath();
		ctx.fillStyle = layer === 0 ? '#A9C6CF' : '#8FB39A';
		ctx.fill();

	}

}

/**
 * The car, facing left, with its wheels standing on (x, y).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} s - Pixels per metre.
 * @param {number} roll - How far the wheels have turned, radians.
 */
function drawCar( ctx, x, y, s, roll ) {

	const A = art(), px = 1 / s;
	ctx.save();
	ctx.translate( x, y );
	ctx.scale( s, - s );
	ctx.lineJoin = 'round';
	ctx.fillStyle = 'rgba(0,0,0,0.25)';
	ctx.beginPath();
	ctx.ellipse( 0, - 0.01, 2.5, 0.06, 0, 0, Math.PI * 2 );
	ctx.fill();
	for ( let k = 0; k < 2; k ++ ) {

		ctx.save();
		ctx.translate( k ? 1.4 : - 1.45, 0.335 );
		ctx.fillStyle = '#141416';
		ctx.beginPath();
		ctx.arc( 0, 0.03, 0.43, 0, Math.PI * 2 ); // the dark of the wheel arch
		ctx.fill();
		ctx.rotate( roll );
		ctx.fillStyle = '#232326';
		ctx.beginPath();
		ctx.arc( 0, 0, 0.335, 0, Math.PI * 2 );
		ctx.fill();
		ctx.fillStyle = '#C9CCD1';
		ctx.beginPath();
		ctx.arc( 0, 0, 0.225, 0, Math.PI * 2 );
		ctx.fill();
		ctx.fillStyle = '#3A3B3F';
		ctx.fill( A.wheelGaps );
		ctx.beginPath();
		ctx.arc( 0, 0, 0.04, 0, Math.PI * 2 );
		ctx.fill();
		ctx.restore();

	}

	ctx.fillStyle = A.car;
	ctx.fill( A.carBody );
	ctx.lineWidth = 1.5 * px;
	ctx.strokeStyle = A.carInk;
	ctx.stroke( A.carBody );
	ctx.lineWidth = 1 * px;
	ctx.stroke( A.carLines );
	ctx.strokeStyle = A.carShade;
	ctx.stroke( A.carCrease );
	ctx.fillStyle = '#2B3742';
	ctx.fill( A.carGlass );
	ctx.strokeStyle = '#14181C';
	ctx.lineWidth = 1.2 * px;
	ctx.stroke( A.carGlass );
	ctx.fillStyle = '#1B1D21';
	ctx.fill( A.carIntake );
	ctx.fillStyle = '#EEF2F5';
	ctx.fill( A.carHead );
	ctx.strokeStyle = A.carInk;
	ctx.lineWidth = 1 * px;
	ctx.stroke( A.carHead );
	ctx.fillStyle = '#C9352E';
	ctx.fill( A.carTail );
	ctx.stroke( A.carTail );
	ctx.fillStyle = A.car;
	ctx.fill( A.carMirror );
	ctx.stroke( A.carMirror );
	ctx.restore();

}

/**
 * The aeroplane, facing left, with the middle of its cabin at (x, y).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} s - Pixels per metre.
 * @param {number} pitch - Nose-up angle, radians.
 * @param {number} time - Turns the propeller.
 * @param {boolean} [pale=false] - Draw everything but the wing faintly.
 */
function drawPlane( ctx, x, y, s, pitch, time, pale = false ) {

	const A = art(), px = 1 / s, ink = pale ? '#A3A6AA' : '#5F6266', skin = pale ? '#F3F3F3' : '#FBFBFB';
	ctx.save();
	ctx.translate( x, y );
	ctx.scale( s, - s );
	ctx.rotate( - pitch );
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	// undercarriage first, so that the legs come out from under the wing and the nose
	ctx.strokeStyle = ink;
	ctx.lineWidth = 0.075;
	ctx.beginPath();
	ctx.moveTo( - 2.3, - 0.4 );
	ctx.lineTo( - 2.36, - 1.02 );
	ctx.moveTo( - 0.5, - 0.4 );
	ctx.lineTo( - 0.46, - 1.04 );
	ctx.stroke();
	for ( let k = 0; k < 2; k ++ ) {

		const wx = k ? - 0.46 : - 2.36, wy = k ? - 1.06 : - 1.04, r = k ? 0.2 : 0.18;
		ctx.fillStyle = pale ? '#9A9C9F' : '#2A2A2D';
		ctx.beginPath();
		ctx.arc( wx, wy, r, 0, Math.PI * 2 );
		ctx.fill();
		ctx.fillStyle = pale ? '#E6E6E6' : '#C9CCD1';
		ctx.beginPath();
		ctx.arc( wx, wy, r * 0.45, 0, Math.PI * 2 );
		ctx.fill();

	}

	// the propeller is a blur with a blade showing through it
	const blade = Math.abs( Math.cos( time * 7 ) );
	ctx.fillStyle = pale ? 'rgba(90,90,90,0.1)' : 'rgba(70,70,70,0.16)';
	ctx.beginPath();
	ctx.ellipse( - 3.14, 0.11, 0.035, 0.98, 0, 0, Math.PI * 2 );
	ctx.fill();
	ctx.fillStyle = pale ? 'rgba(90,90,90,0.25)' : 'rgba(50,50,50,0.5)';
	ctx.beginPath();
	ctx.ellipse( - 3.14, 0.11, 0.03, 0.12 + 0.86 * blade, 0, 0, Math.PI * 2 );
	ctx.fill();

	ctx.lineWidth = 1.4 * px;
	ctx.strokeStyle = ink;
	ctx.fillStyle = skin;
	ctx.fill( A.planeBody );
	ctx.stroke( A.planeBody );
	if ( ! pale ) {

		ctx.strokeStyle = palette().c1;
		ctx.lineWidth = 0.07;
		ctx.stroke( A.planeStripe );
		ctx.strokeStyle = ink;

	}

	ctx.lineWidth = 1 * px;
	ctx.stroke( A.planeLines );
	ctx.fillStyle = pale ? '#D9E4EA' : '#B9D3E2';
	ctx.fill( A.planeGlass );
	ctx.stroke( A.planeGlass );
	ctx.fillStyle = skin;
	ctx.fill( A.planeTail );
	ctx.stroke( A.planeTail );
	ctx.fillStyle = pale ? '#E4E4E4' : '#D8DADD';
	ctx.fill( A.planeSpinner );
	ctx.stroke( A.planeSpinner );
	ctx.fillStyle = skin;
	ctx.fill( A.planeFairing );
	ctx.stroke( A.planeFairing );
	ctx.fillStyle = A.wing;
	ctx.fill( A.planeWing );
	ctx.strokeStyle = A.wingInk;
	ctx.lineWidth = 1.4 * px;
	ctx.stroke( A.planeWing );
	ctx.restore();

}

// --- the air round the car ---------------------------------------------------------------------------------

let _carFlow = null;

/**
 * The flow of air over the car, as an ideal fluid would make it: the car's outline, standing on
 * the ground, is covered with source panels whose strengths are solved so that no air crosses
 * the outline, and a mirror image of every panel below the road keeps air from crossing the
 * ground. The field is steady in the car's frame, so it is worked out once on a grid.
 *
 * @return {{sample: function(number, number, {u: number, v: number}):boolean}} `sample( x, y, out )`
 *     takes a point in metres from the middle of the car and gives the air's velocity there as seen
 *     from the ground, as a fraction of the car's speed with x positive towards the tail; it returns
 *     false inside the car.
 */
function carFlow() {

	if ( _carFlow ) return _carFlow;
	// the outline from the road at the nose, over the roof, to the road at the tail
	let pts = [ - 2.4, 0, - 2.4, 0.45, - 2.33, 0.66, - 2.18, 0.75, - 1.6, 0.86, - 1.02, 0.93, - 0.6, 1.2, - 0.12, 1.4, 0.4, 1.445, 0.92, 1.38, 1.35, 1.2, 1.78, 1.03, 2.28, 0.98, 2.38, 0.8, 2.38, 0 ];
	for ( let pass = 0; pass < 2; pass ++ ) { // cut the corners twice to round them

		const next = [ pts[ 0 ], pts[ 1 ] ];
		for ( let k = 0; k + 3 < pts.length; k += 2 ) next.push( 0.75 * pts[ k ] + 0.25 * pts[ k + 2 ], 0.75 * pts[ k + 1 ] + 0.25 * pts[ k + 3 ], 0.25 * pts[ k ] + 0.75 * pts[ k + 2 ], 0.25 * pts[ k + 1 ] + 0.75 * pts[ k + 3 ] );
		next.push( pts[ pts.length - 2 ], pts[ pts.length - 1 ] );
		pts = next;

	}

	// panels of equal length
	const M = 76, n = pts.length / 2, along = [ 0 ];
	for ( let k = 1; k < n; k ++ ) along.push( along[ k - 1 ] + Math.hypot( pts[ 2 * k ] - pts[ 2 * k - 2 ], pts[ 2 * k + 1 ] - pts[ 2 * k - 1 ] ) );
	const ex = new Float64Array( M + 1 ), ey = new Float64Array( M + 1 );
	for ( let m = 0, k = 1; m <= M; m ++ ) {

		const d = along[ n - 1 ] * m / M;
		while ( k < n - 1 && along[ k ] < d ) k ++;
		const t = ( d - along[ k - 1 ] ) / ( along[ k ] - along[ k - 1 ] );
		ex[ m ] = lerp( pts[ 2 * k - 2 ], pts[ 2 * k ], t );
		ey[ m ] = lerp( pts[ 2 * k - 1 ], pts[ 2 * k + 1 ], t );

	}

	const tx = new Float64Array( M ), ty = new Float64Array( M ), len = new Float64Array( M ), w = [ 0, 0 ];
	for ( let m = 0; m < M; m ++ ) {

		len[ m ] = Math.hypot( ex[ m + 1 ] - ex[ m ], ey[ m + 1 ] - ey[ m ] );
		tx[ m ] = ( ex[ m + 1 ] - ex[ m ] ) / len[ m ];
		ty[ m ] = ( ey[ m + 1 ] - ey[ m ] ) / len[ m ];

	}

	// velocity at (x, y) from panel m with unit strength; the outward normal is (−ty, tx)
	const one = ( m, x, y, self ) => {

		const dx = x - ex[ m ], dy = y - ey[ m ], xi = dx * tx[ m ] + dy * ty[ m ], eta = - dx * ty[ m ] + dy * tx[ m ], L = len[ m ];
		const ut = self ? 0 : Math.log( ( xi * xi + eta * eta + 1e-12 ) / ( ( xi - L ) ** 2 + eta * eta + 1e-12 ) ) / ( 4 * Math.PI );
		const un = self ? 0.5 : ( Math.atan2( eta, xi - L ) - Math.atan2( eta, xi ) ) / ( 2 * Math.PI );
		w[ 0 ] = ut * tx[ m ] - un * ty[ m ];
		w[ 1 ] = ut * ty[ m ] + un * tx[ m ];

	};

	// a panel together with its image in the road
	const pair = ( m, x, y, self, out ) => {

		one( m, x, y, self );
		const u = w[ 0 ], v = w[ 1 ];
		one( m, x, - y, false );
		out[ 0 ] = u + w[ 0 ];
		out[ 1 ] = v - w[ 1 ];

	};

	// strengths that stop the oncoming air (unit speed towards +x) from crossing any panel
	const a = new Float64Array( M * M ), b = new Float64Array( M ), q = [ 0, 0 ];
	for ( let i = 0; i < M; i ++ ) {

		const cx = ( ex[ i ] + ex[ i + 1 ] ) / 2, cy = ( ey[ i ] + ey[ i + 1 ] ) / 2;
		for ( let j = 0; j < M; j ++ ) {

			pair( j, cx, cy, i === j, q );
			a[ i * M + j ] = - q[ 0 ] * ty[ i ] + q[ 1 ] * tx[ i ];

		}

		b[ i ] = ty[ i ];

	}

	for ( let c = 0; c < M; c ++ ) { // elimination with pivoting

		let p = c;
		for ( let r = c + 1; r < M; r ++ ) if ( Math.abs( a[ r * M + c ] ) > Math.abs( a[ p * M + c ] ) ) p = r;
		if ( p !== c ) {

			for ( let k = 0; k < M; k ++ ) [ a[ c * M + k ], a[ p * M + k ] ] = [ a[ p * M + k ], a[ c * M + k ] ];
			[ b[ c ], b[ p ] ] = [ b[ p ], b[ c ] ];

		}

		for ( let r = c + 1; r < M; r ++ ) {

			const f = a[ r * M + c ] / a[ c * M + c ];
			if ( f === 0 ) continue;
			for ( let k = c; k < M; k ++ ) a[ r * M + k ] -= f * a[ c * M + k ];
			b[ r ] -= f * b[ c ];

		}

	}

	for ( let r = M - 1; r >= 0; r -- ) {

		for ( let k = r + 1; k < M; k ++ ) b[ r ] -= a[ r * M + k ] * b[ k ];
		b[ r ] /= a[ r * M + r ];

	}

	// the field on a grid, and which nodes lie inside the car
	const X0 = - 13, H = 0.2, NX = 131, NY = 36;
	const gu = new Float32Array( NX * NY ), gv = new Float32Array( NX * NY ), solid = new Uint8Array( NX * NY );
	for ( let j = 0; j < NY; j ++ ) for ( let i = 0; i < NX; i ++ ) {

		const x = X0 + i * H, y = j * H, g = j * NX + i;
		let inside = false;
		for ( let m = 0; m < M; m ++ ) if ( ( ey[ m ] > y ) !== ( ey[ m + 1 ] > y ) && x < ex[ m ] + ( y - ey[ m ] ) / ( ey[ m + 1 ] - ey[ m ] ) * ( ex[ m + 1 ] - ex[ m ] ) ) inside = ! inside;
		if ( inside ) {

			solid[ g ] = 1;
			continue;

		}

		let u = 0, v = 0;
		for ( let m = 0; m < M; m ++ ) {

			pair( m, x, y, false, q );
			u += b[ m ] * q[ 0 ];
			v += b[ m ] * q[ 1 ];

		}

		const sp = Math.hypot( u, v ), k = sp > 1.6 ? 1.6 / sp : 1; // an ideal fluid races round sharp corners; real air does not
		gu[ g ] = u * k;
		gv[ g ] = v * k;

	}

	function sample( x, y, out ) {

		const fi = ( x - X0 ) / H, fj = y / H;
		out.u = out.v = 0;
		if ( fi < 0 || fi >= NX - 1 || fj < 0 || fj >= NY - 1 ) return true;
		const i = Math.floor( fi ), j = Math.floor( fj ), p = fi - i, r = fj - j, g = j * NX + i;
		if ( solid[ Math.round( fj ) * NX + Math.round( fi ) ] ) return false;
		out.u = ( gu[ g ] * ( 1 - p ) + gu[ g + 1 ] * p ) * ( 1 - r ) + ( gu[ g + NX ] * ( 1 - p ) + gu[ g + NX + 1 ] * p ) * r;
		out.v = ( gv[ g ] * ( 1 - p ) + gv[ g + 1 ] * p ) * ( 1 - r ) + ( gv[ g + NX ] * ( 1 - p ) + gv[ g + NX + 1 ] * p ) * r;
		return true;

	}

	return ( _carFlow = { sample } );

}

/**
 * Adds a thin arrow centred on (x, y) to the current path: a shaft and two short strokes for
 * the head, which shrink with the arrow.
 */
function addArrow( ctx, x, y, dx, dy, head ) {

	const len = Math.hypot( dx, dy );
	if ( len < 1.2 ) return;
	const x1 = x + dx / 2, y1 = y + dy / 2, h = Math.min( head, len * 0.45 ) / len;
	ctx.moveTo( x - dx / 2, y - dy / 2 );
	ctx.lineTo( x1, y1 );
	ctx.moveTo( x1 - ( dx * 0.82 - dy * 0.57 ) * h, y1 - ( dy * 0.82 + dx * 0.57 ) * h );
	ctx.lineTo( x1, y1 );
	ctx.lineTo( x1 - ( dx * 0.82 + dy * 0.57 ) * h, y1 - ( dy * 0.82 - dx * 0.57 ) * h );

}

const _air = { u: 0, v: 0 };

/**
 * Arrows for the velocity of the air round the car, on a lattice fixed to the panel.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} px - Left of the panel.
 * @param {number} pw
 * @param {number} s - Pixels per metre.
 * @param {number} gy - Screen y of the road.
 * @param {number} top - Screen y above which no arrows are drawn.
 * @param {number} carX - Screen x of the middle of the car.
 * @param {boolean} fromCar - Measure from the car instead of from the ground.
 * @param {string} color
 */
function carArrows( ctx, px, pw, s, gy, top, carX, fromCar, color ) {

	const flow = carFlow(), step = pw / 34, reach = step * 0.7;
	ctx.beginPath();
	for ( let y = gy - step * 0.5; y > top; y -= step ) for ( let x = px + step / 2; x < px + pw; x += step ) {

		if ( ! flow.sample( ( x - carX ) / s, ( gy - y ) / s, _air ) ) continue;
		addArrow( ctx, x, y, ( _air.u + ( fromCar ? 1 : 0 ) ) * reach, - _air.v * reach, step * 0.26 );

	}

	ctx.strokeStyle = color;
	ctx.lineWidth = Math.max( 1.1, step * 0.07 );
	ctx.stroke();

}

/** x wrapped into the half-open range of length `period` centred on zero. */
const wrap = ( x, period ) => x - period * Math.floor( x / period + 0.5 );

/**
 * Two views of the same journey, one above the other: by default the upper one is fixed to the
 * ground and the lower one travels with the vehicle.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl
 * @param {Object} o
 * @param {string} o.description
 * @param {boolean} [o.plane=false] - An aeroplane in the sky instead of a car on a road.
 * @param {boolean} [o.arrows=false] - Show the velocity of the air.
 * @param {boolean} [o.wind=false] - Compare driving through still air (above) with standing in a wind (below).
 * @param {Array<string>} o.names - What the two views are called.
 * @return {Figure}
 */
function framesFigure( container, timeEl, { description, plane = false, arrows = false, wind = false, names } ) {

	const P = palette(), span = plane ? 27 : 20, period = plane ? 40 : 3 * SPAN, speed = plane ? 9 : 5;
	const ink = withAlpha( P.ink, 0.78 );
	let travelled = 0;
	const fig = new Figure( container, {
		aspect: 1 / 0.64,
		animated: true,
		resettable: true,
		label: description,
		params: { time: 0.5 },
		update( f, dt ) {

			travelled += dt * speed * 2 * f.params.time;

		},
		reset() {

			travelled = 0;

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, gap = Math.round( W * 0.02 ), ph = ( H - gap ) / 2, s = W / span;
			for ( let view = 0; view < 2; view ++ ) {

				const py = view * ( ph + gap ), riding = wind ? view === 0 : view === 1;
				// in the ground's view the vehicle moves left; in its own view the camera goes with it; a parked car stays put
				const parked = wind && view === 1, x = parked ? 0 : - travelled;
				const cam = riding ? x : 0, vx = W / 2 + ( riding || parked ? 0 : wrap( x, period ) ) * s, air = parked ? travelled : 0;
				beginPanel( ctx, 0, py, W, ph, plane ? HIGH_SKY : SKY );
				if ( plane ) {

					hills( ctx, 0, py, W, ph, s, cam * 0.25 );
					for ( let row = 0; row < 3; row ++ ) parcels( ctx, 0, W, s, cam, py + ph * ( 0.2 + 0.26 * row ), 4.5, row * 1.5 );
					drawPlane( ctx, vx, py + ph * 0.5, s, 0.035, f.time );

				} else {

					const gy = roadScene( ctx, 0, py, W, ph, s, cam );
					if ( arrows || wind ) wash( ctx, 0, py, W, ph, 'rgba(255,255,255,0.5)' );
					const high = Math.max( py + 0.75 * s, gy - 5.3 * s );
					parcels( ctx, 0, W, s, cam, high, 6, air );
					if ( arrows || wind ) carArrows( ctx, 0, W, s, gy, high + 0.45 * s + 6, vx, wind || view === 1, ink );
					drawCar( ctx, vx, gy, s, parked ? 0 : travelled / 0.335 );

				}

				endPanel( ctx, 0, py, W, ph, names[ view ] );

			}

		}
	} );
	fig.slider( timeEl, 'time', { label: 'Speed of time', color: P.muted, format: ( t ) => `${ ( 2 * t ).toFixed( 1 ) } times` } );
	return fig;

}

const _tip = { size: 0, color: '', align: 'center', baseline: 'middle' };

/**
 * The four forces on a vehicle moving at a steady speed, with a slider for that speed.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} speedEl
 * @param {boolean} plane
 * @return {Figure}
 */
function forcesFigure( container, speedEl, plane ) {

	const P = palette(), span = plane ? 15 : 11.5;
	let travelled = 0;

	const fills = [ P.c2, P.c1, P.c0, P.c5 ], tints = fills.map( ( c ) => shade( c, 0.72 ) );

	// an outlined arrow from (x, y), named beside its tip
	function force( ctx, x, y, dx, dy, k, name ) {

		vector( ctx, x, y, x + dx, y + dy, fills[ k ], labelSize( 20 ) * 0.42, P.ink );
		const level = dy === 0, ux = Math.sign( dx ), uy = Math.sign( dy );
		_tip.size = labelSize( 16 );
		_tip.color = tints[ k ];
		_tip.align = level && ux < 0 ? 'right' : 'left';
		label( ctx, name, level ? x + dx + ux * 8 : x + 11, level ? y : y + dy - uy * _tip.size * 0.6, _tip );

	}

	const fig = new Figure( container, {
		aspect: plane ? 2.1 : 2.3,
		animated: true,
		label: plane ? 'An aeroplane in steady flight with arrows for lift, weight, thrust and drag' : 'A car at a steady speed with arrows for its weight, the push of the ground, the push of its wheels and drag',
		params: { speed: 0.6 },
		update( f, dt ) {

			travelled += dt * ( plane ? 16 : 9 ) * lerp( plane ? 0.5 : 0.3, 1, f.params.speed );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, s = W / span, v = lerp( plane ? 0.5 : 0.3, 1, f.params.speed );
			const unit = clamp( W / 700, 0.55, 1 ) * ( plane ? 74 : 66 ), drag = unit * ( plane ? 0.62 * v * v + 0.13 / ( v * v ) : 0.85 * v * v ); // a wing's drag also has a part that grows as it slows and tilts
			beginPanel( ctx, 0, 0, W, H, plane ? HIGH_SKY : SKY );
			let cx = W / 2, cy;
			if ( plane ) {

				hills( ctx, 0, 0, W, H, s, - travelled * 0.25 );
				for ( let row = 0; row < 3; row ++ ) parcels( ctx, 0, W, s, - travelled, H * ( 0.16 + 0.3 * row ), 4.5, row * 1.5 );
				cy = H * 0.5;
				// the slower the flight, the steeper the wing must meet the air to carry the same weight
				drawPlane( ctx, cx, cy, s, ( 4 / ( v * v ) - 2 ) * Math.PI / 180, f.time );
				cx -= 0.55 * s;
				cy -= 0.1 * s;

			} else {

				const gy = roadScene( ctx, 0, 0, W, H, s, - travelled );
				drawCar( ctx, cx, gy, s, travelled / 0.335 );
				cx -= 0.1 * s;
				cy = gy - 0.66 * s;

			}

			wash( ctx, 0, 0, W, H, 'rgba(255,255,255,0.22)' );
			force( ctx, cx, cy, 0, - unit, 0, plane ? 'lift' : 'ground' );
			force( ctx, cx, cy, 0, unit, 1, 'weight' );
			force( ctx, cx, cy, - drag, 0, 2, plane ? 'thrust' : 'push' );
			force( ctx, cx, cy, drag, 0, 3, 'drag' );
			// the centre of mass, where the forces are drawn from
			circle( ctx, cx, cy, 6.5, '#FFFFFF', P.ink, 1.4 );
			ctx.fillStyle = P.ink;
			ctx.beginPath();
			ctx.moveTo( cx, cy );
			ctx.arc( cx, cy, 6.5, 0, Math.PI / 2 );
			ctx.closePath();
			ctx.moveTo( cx, cy );
			ctx.arc( cx, cy, 6.5, Math.PI, Math.PI * 1.5 );
			ctx.closePath();
			ctx.fill();
			endPanel( ctx, 0, 0, W, H, null );

		}
	} );
	fig.slider( speedEl, 'speed', { label: 'Speed', color: P.c5 } );
	return fig;

}

/** The aeroplane drawn large and pale, with the wing's section picked out. */
function sectionFigure( container ) {

	const P = palette();
	const tint = shade( P.c0, 0.7 );
	return new Figure( container, {
		aspect: 2.4,
		label: 'A side view of the aeroplane with the cross-section of its wing coloured',
		draw( f, ctx ) {

			const W = f.width, H = f.height, s = W / 8.3, cx = W * 0.47, cy = H * 0.56;
			beginPanel( ctx, 0, 0, W, H, HIGH_SKY );
			wash( ctx, 0, 0, W, H, 'rgba(255,255,255,0.45)' );
			drawPlane( ctx, cx, cy, s, 0, 0.1, true );
			endPanel( ctx, 0, 0, W, H, null );
			callout( ctx, 'airfoil', cx - 0.1 * s, cy + 0.36 * s, cx + 0.7 * s, cy + 0.98 * s, tint );

		}
	} );

}

// --- the air round a wing ------------------------------------------------------------------------------

const _pt = { x: 0, y: 0 }, wings = [];

/**
 * Whether a wing figure is the one nearest the middle of the window. Each runs a costly
 * simulation, so only that one advances; the answer is refreshed a few times a second.
 *
 * @param {Object} wing - An entry of `wings`: `{ fig, turn, nearest }`.
 * @return {boolean}
 */
function nearestWing( wing ) {

	if ( wing.turn -- > 0 ) return wing.nearest;
	wing.turn = 12;
	let best = null, least = Infinity;
	for ( const w of wings ) {

		const r = w.fig.container.getBoundingClientRect(), d = Math.abs( ( r.top + r.bottom ) / 2 - window.innerHeight / 2 );
		if ( d < least ) {

			least = d;
			best = w;

		}

	}

	return ( wing.nearest = best === wing );

}

/**
 * A simulated flow round a wing section, seen from the wing with the oncoming air level, drawn
 * as a lattice of velocity arrows and optionally as lines of markers that the air carries along.
 *
 * @param {HTMLElement} container
 * @param {?HTMLElement} timeEl - Slot for a slider that sets the speed of time, if the figure has one.
 * @param {Object} o
 * @param {string} o.description
 * @param {number} o.thickness - Shape parameters of the section, as `AirfoilFlow` takes them.
 * @param {number} o.camber
 * @param {number} o.angle - Angle of attack, radians.
 * @param {boolean} [o.markers=false] - Release lines of markers, and let a click drop one.
 * @param {?{thickness: number, camber: number, angle: number}} [o.ghost] - Another section to outline in dashes.
 * @return {Figure}
 */
function wingFigure( container, timeEl, { description, thickness, camber, angle, markers = false, ghost = null } ) {

	const P = palette();
	const flow = new AirfoilFlow( { thickness, camber, angle, reynolds: 6000, radial: 64, around: 128 } );
	const ns = flow.ns, nt = flow.nt, ca = Math.cos( angle ), sa = Math.sin( angle );
	const WIDE = 2.15, LEFT = - 0.56, COLS = 34, ROWS = 15, STEP = WIDE / COLS; // the view, in chords

	// the view is the flow's own frame turned by the angle of attack about the quarter chord
	const toView = ( x, y, out ) => {

		out.x = 0.25 + ( x - 0.25 ) * ca + y * sa;
		out.y = - ( x - 0.25 ) * sa + y * ca;
		return out;

	};

	const outline = ( f, turn ) => {

		const pts = Float32Array.from( f.surface() ), c = Math.cos( turn ), s = Math.sin( turn );
		for ( let k = 0; k < pts.length; k += 2 ) {

			const x = pts[ k ] - 0.25, y = pts[ k + 1 ];
			pts[ k ] = 0.25 + x * c + y * s;
			pts[ k + 1 ] = - x * s + y * c;

		}

		return pts;

	};

	const shape = outline( flow, angle );
	const shadow = ghost ? outline( new AirfoilFlow( { thickness: ghost.thickness, camber: ghost.camber, angle: ghost.angle, radial: 16, around: 128 } ), ghost.angle ) : null;

	// velocity, grid velocity and position at grid coordinates (s, θ), from the node arrays
	const at = { u: 0, v: 0, sd: 0, td: 0, x: 0, y: 0 };
	let k00 = 0, k01 = 0, k10 = 0, k11 = 0, w00 = 0, w01 = 0, w10 = 0, w11 = 0;
	const blend = ( f ) => f[ k00 ] * w00 + f[ k10 ] * w10 + f[ k01 ] * w01 + f[ k11 ] * w11;
	function sample( s, t ) {

		const fj = clamp( s / flow.ds, 0, ns - 1.001 ), fi = t / flow.dth, j = Math.floor( fj ), i0 = Math.floor( fi ), a = fj - j, b = fi - i0;
		const i = ( ( i0 % nt ) + nt ) % nt;
		k00 = j * nt + i;
		k01 = j * nt + ( i + 1 ) % nt;
		k10 = k00 + nt;
		k11 = k01 + nt;
		w00 = ( 1 - a ) * ( 1 - b );
		w10 = a * ( 1 - b );
		w01 = ( 1 - a ) * b;
		w11 = a * b;
		const u = at.u = blend( flow.u ), v = at.v = blend( flow.v ), xs = blend( flow.xs ), ys = blend( flow.ys ), h2 = xs * xs + ys * ys;
		at.x = blend( flow.x );
		at.y = blend( flow.y );
		at.sd = ( xs * u + ys * v ) / h2;
		at.td = ( - ys * u + xs * v ) / h2;

	}

	// grid coordinates of a point of the view, or null inside the wing
	const locate = ( vx, vy ) => flow.locate( 0.25 + ( vx - 0.25 ) * ca - vy * sa, ( vx - 0.25 ) * sa + vy * ca );

	// the lattice of arrows and the starting line of the markers are found on first use
	const lattice = new Float32Array( COLS * ROWS * 2 ), LINE = 19, start = new Float32Array( LINE * 2 );
	let ready = false;
	function prepare() {

		ready = true;
		for ( let j = 0; j < ROWS; j ++ ) for ( let i = 0; i < COLS; i ++ ) {

			const g = locate( LEFT + ( i + 0.5 ) * STEP, ( j - ( ROWS - 1 ) / 2 ) * STEP ), k = ( j * COLS + i ) * 2;
			lattice[ k ] = g ? g.s : - 1;
			lattice[ k + 1 ] = g ? g.t : 0;

		}

		for ( let k = 0; k < LINE; k ++ ) {

			const g = locate( LEFT + 0.03, ( k - ( LINE - 1 ) / 2 ) * 0.05 );
			start[ k * 2 ] = g.s;
			start[ k * 2 + 1 ] = g.t;

		}

	}

	// markers: grid coordinates, age, kind (0 free, 1 released in a line, 2 dropped by the reader) and a ring of past positions
	const M = 150, TRAIL = 40, EVERY = 0.5, LIFE = 9; // LIFE retires markers that the slow air next to the surface has all but stopped
	const ms = new Float32Array( M ), mt = new Float32Array( M ), age = new Float32Array( M ), kind = new Uint8Array( M );
	const trail = new Float32Array( M * TRAIL * 2 ), head = new Uint16Array( M ), filled = new Uint16Array( M );
	let clock = EVERY, cursor = 0, hint = 1, dropped = false, scale = 1, middle = 0;
	const X = ( x ) => ( x - LEFT ) * scale, Y = ( y ) => middle - y * scale; // view to pixels, set at the top of draw
	const arrowInk = withAlpha( P.ink, markers ? 0.2 : 0.7 ), trailInk = withAlpha( P.ink, 0.3 ), ownInk = withAlpha( P.c1, 0.55 ), ghostInk = withAlpha( P.ink, 0.55 );
	const hintLabel = { align: 'right', size: 15, color: P.muted, alpha: 1 };

	function spawn( s, t, k ) {

		for ( let n = 0; n < M; n ++ ) {

			const m = ( cursor + n ) % M;
			if ( kind[ m ] ) continue;
			cursor = m + 1;
			ms[ m ] = Math.max( s, 1e-4 );
			mt[ m ] = t;
			age[ m ] = 0;
			kind[ m ] = k;
			head[ m ] = filled[ m ] = 0;
			return;

		}

	}

	function carry( h ) {

		flow.computeVelocity();
		for ( let m = 0; m < M; m ++ ) {

			if ( ! kind[ m ] ) continue;
			sample( ms[ m ], mt[ m ] ); // a midpoint step in grid coordinates
			sample( ms[ m ] + 0.5 * h * at.sd, mt[ m ] + 0.5 * h * at.td );
			ms[ m ] = Math.max( 1e-4, ms[ m ] + h * at.sd );
			mt[ m ] += h * at.td;
			age[ m ] += h;
			sample( ms[ m ], mt[ m ] );
			toView( at.x, at.y, _pt );
			const k = ( m * TRAIL + head[ m ] ) * 2;
			trail[ k ] = _pt.x;
			trail[ k + 1 ] = _pt.y;
			head[ m ] = ( head[ m ] + 1 ) % TRAIL;
			if ( filled[ m ] < TRAIL ) filled[ m ] ++;
			if ( _pt.x > LEFT + WIDE + 0.4 || Math.abs( _pt.y ) > 0.9 || ms[ m ] > flow.smax * 0.98 || age[ m ] > LIFE ) kind[ m ] = 0;

		}

		clock += h;
		if ( clock >= EVERY ) {

			clock -= EVERY;
			for ( let k = 0; k < LINE; k ++ ) spawn( start[ k * 2 ], start[ k * 2 + 1 ], 1 );

		}

	}

	const fig = new Figure( container, {
		aspect: 2.2,
		animated: true,
		label: description,
		params: { time: 0.7 },
		update( f, dt ) {

			if ( ! ready ) prepare();
			if ( ! nearestWing( self ) ) return;
			const before = flow.time;
			flow.advance( dt * ( timeEl ? 0.7 * f.params.time : 0.45 ), 3 ); // a few steps a frame at most, so the page stays smooth
			if ( markers && flow.time > before ) carry( flow.time - before );
			if ( dropped ) hint = Math.max( 0, hint - dt * 2 );

		},
		draw( f, ctx ) {

			if ( ! ready ) prepare();
			const W = f.width, H = f.height, s = scale = W / WIDE;
			middle = H / 2;
			hintLabel.size = labelSize( 15 );
			hintLabel.alpha = hint;
			flow.computeVelocity();
			const reach = 0.74 * STEP * s;
			ctx.beginPath();
			for ( let j = 0; j < ROWS; j ++ ) for ( let i = 0; i < COLS; i ++ ) {

				const k = ( j * COLS + i ) * 2;
				if ( lattice[ k ] < 0 ) continue;
				sample( lattice[ k ], lattice[ k + 1 ] );
				addArrow( ctx, X( LEFT + ( i + 0.5 ) * STEP ), Y( ( j - ( ROWS - 1 ) / 2 ) * STEP ), ( at.u * ca + at.v * sa ) * reach, ( at.u * sa - at.v * ca ) * reach, STEP * s * 0.26 );

			}

			ctx.strokeStyle = arrowInk;
			ctx.lineWidth = Math.max( 1.1, STEP * s * 0.07 );
			ctx.stroke();

			for ( let m = 0; m < M; m ++ ) {

				if ( ! kind[ m ] || filled[ m ] < 1 ) continue;
				const n = filled[ m ], first = ( head[ m ] - n + TRAIL ) % TRAIL, own = kind[ m ] === 2;
				ctx.globalAlpha = fadeWindow( age[ m ], 0, LIFE, 0.12 );
				ctx.beginPath();
				for ( let q = 0; q < n; q ++ ) {

					const k = ( m * TRAIL + ( first + q ) % TRAIL ) * 2;
					q === 0 ? ctx.moveTo( X( trail[ k ] ), Y( trail[ k + 1 ] ) ) : ctx.lineTo( X( trail[ k ] ), Y( trail[ k + 1 ] ) );

				}

				ctx.strokeStyle = own ? ownInk : trailInk;
				ctx.lineWidth = own ? 2 : 1.5;
				ctx.stroke();
				const k = ( m * TRAIL + ( head[ m ] - 1 + TRAIL ) % TRAIL ) * 2;
				circle( ctx, X( trail[ k ] ), Y( trail[ k + 1 ] ), own ? 3.6 : 2.3, own ? P.c1 : P.ink );

			}

			ctx.globalAlpha = 1;
			if ( shadow ) {

				ctx.beginPath();
				for ( let k = 0; k < shadow.length; k += 2 ) k === 0 ? ctx.moveTo( X( shadow[ 0 ] ), Y( shadow[ 1 ] ) ) : ctx.lineTo( X( shadow[ k ] ), Y( shadow[ k + 1 ] ) );
				ctx.closePath();
				ctx.setLineDash( DASH );
				ctx.strokeStyle = ghostInk;
				ctx.lineWidth = 1.5;
				ctx.stroke();
				ctx.setLineDash( [] );

			}

			ctx.beginPath();
			for ( let k = 0; k < shape.length; k += 2 ) k === 0 ? ctx.moveTo( X( shape[ 0 ] ), Y( shape[ 1 ] ) ) : ctx.lineTo( X( shape[ k ] ), Y( shape[ k + 1 ] ) );
			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.strokeStyle = art().wingInk;
			ctx.lineWidth = 1.6;
			ctx.stroke();
			if ( markers ) label( ctx, 'click to drop a marker', W - 14, H - 16, hintLabel );

		}
	} );

	const self = { fig, turn: 0, nearest: false };
	wings.push( self );
	if ( markers ) {

		fig.wrapper.style.cursor = 'crosshair';
		fig.canvas.addEventListener( 'click', ( e ) => {

			const r = fig.canvas.getBoundingClientRect(), s = fig.width / WIDE;
			const g = locate( LEFT + ( e.clientX - r.left ) / s, ( fig.height / 2 - ( e.clientY - r.top ) ) / s );
			if ( ! g ) return;
			spawn( g.s, g.t, 2 );
			dropped = true;
			fig.invalidate();

		} );

	}

	if ( timeEl ) fig.slider( timeEl, 'time', { label: 'Speed of time', color: P.muted, format: ( t ) => `${ Math.round( t * 100 ) } percent` } );
	return fig;

}

const WING = { thickness: 0.11, camber: 0.06, angle: 0.08 };

export const figures = [
	{
		id: 'vel-gas',
		title: 'Air in a box',
		text: 'Air is a crowd of molecules, drawn here as small spheres in a cube that you can drag to turn, and each of them flies in a straight line until it strikes another and bounces off in a new direction, which happens so quickly in real air that the slider is needed to slow time down enough to follow them.',
		controls: [ 'slider' ],
		build: ( container, time ) => gasFigure( container, { seed: 11, time, description: 'A cube filled with small spheres that fly about and bounce off each other' } )
	},
	{
		id: 'vel-tracked',
		title: 'A few molecules followed',
		text: 'When the crowd is faded and a handful of molecules are <span class="naz-c5">marked with an arrow</span> that points the way each one is going and grows with its speed, you can see that every collision swings the arrow round to a new direction and that no two molecules agree for long.',
		controls: [ 'slider' ],
		build: ( container, time ) => gasFigure( container, { seed: 23, faded: true, tracked: 16, time, description: 'The same gas drawn pale, with sixteen molecules marked in red and carrying arrows that show their velocities' } )
	},
	{
		id: 'vel-average',
		title: 'Averaging velocities',
		text: 'To find where a group of molecules is going as a whole you average their velocities, which the slider does in steps by sliding the three arrows head to tail, joining the first tail to the last head to make <span class="naz-c2">their sum</span>, and then shrinking that sum to a third of its length.',
		controls: [ 'slider' ],
		build: averageFigure
	},
	{
		id: 'vel-parcel',
		title: 'The velocity of a parcel',
		text: 'The same average taken over every <span class="naz-c5">molecule inside a small box</span> gives the <span class="naz-c2">arrow at its centre</span>, which jumps about while the box holds only a few molecules and shrinks towards nothing as the box grows, because in still air the random motions cancel each other out.',
		controls: [ 'slider', 'slider' ],
		build: ( container, time, size ) => gasFigure( container, { seed: 37, faded: true, parcel: true, time, size, description: 'A dotted box inside the gas colours the molecules within it red, and an arrow shows their average velocity' } )
	},
	{
		id: 'vel-wind',
		title: 'Wind among the molecules',
		text: 'A <span class="naz-c3">wind</span> adds the same small push to every molecule, and although the whole crowd then drifts steadily to one side, the push is so much smaller than the random speeds that the <span class="naz-c5">marked arrows</span> look just as disordered as before.',
		controls: [ 'slider', 'slider' ],
		build: ( container, time, wind ) => gasFigure( container, { seed: 41, faded: true, tracked: 16, windy: true, time, wind, description: 'The gas with a wind added: the marked molecules still fly in all directions while the crowd drifts sideways' } )
	},
	{
		id: 'vel-wind-parcel',
		title: 'Wind as an average',
		text: 'Averaging over a box brings the <span class="naz-c3">wind</span> back into view, since the random parts cancel while the shared push remains, and this steady average over a <span class="naz-c5">parcel of many molecules</span> is what the velocity of the air at a place means from here on.',
		controls: [ 'slider', 'slider', 'slider' ],
		build: ( container, time, wind, size ) => gasFigure( container, { seed: 53, faded: true, parcel: true, windy: true, time, wind, size, description: 'The averaging box in a windy gas: its arrow settles on the direction and speed of the wind as the box grows' } )
	},
	{
		id: 'vel-car-frames',
		title: 'Two ways to watch a car',
		text: 'Velocity always depends on who measures it, so someone standing by the road sees the <span class="naz-c3">car</span> move through air that stays where it is, marked here by dashed squares, while the driver in the lower view sees the same squares, and the whole landscape with them, rush past a car that stays put.',
		controls: [ 'slider' ],
		build: ( container, time ) => framesFigure( container, time, { names: [ 'seen from the ground', 'seen from the car' ], description: 'A car on a road shown twice: from the roadside the car moves and the air stands still, and from the car the air and the landscape move' } )
	},
	{
		id: 'vel-car-air',
		title: 'The air around the car',
		text: 'Arrows now show the velocity of the air at each place, and from the ground only the air near the <span class="naz-c3">car</span> moves, pushed ahead of the nose, lifted over the roof and drawn along behind the tail, whereas from the car all of the air streams backwards and merely bends round the body.',
		controls: [ 'slider' ],
		build: ( container, time ) => framesFigure( container, time, { arrows: true, names: [ 'seen from the ground', 'seen from the car' ], description: 'The same two views with arrows for the velocity of the air: disturbed only near the car in the upper view, streaming past it in the lower view' } )
	},
	{
		id: 'vel-car-wind',
		title: 'A parked car in the wind',
		text: 'A <span class="naz-c3">car</span> driving through still air and a car parked in a wind of the same speed are surrounded by exactly the same arrows when each is watched from the car, which is why only the velocity of the air relative to a body matters and why a wind tunnel can stand in for the open road.',
		controls: [ 'slider' ],
		build: ( container, time ) => framesFigure( container, time, { wind: true, names: [ 'driving through still air', 'parked in a wind' ], description: 'A car driving through still air above and a parked car in a wind below, with the same arrows of air velocity round both' } )
	},
	{
		id: 'vel-plane-frames',
		title: 'The same in the sky',
		text: 'Nothing changes in the sky, where an observer on the ground sees an aeroplane fly through still air while the pilot sees that air arrive from ahead at the speed of flight, and it is the pilot’s point of view that the rest of the article takes.',
		controls: [ 'slider' ],
		build: ( container, time ) => framesFigure( container, time, { plane: true, names: [ 'seen from the ground', 'seen from the aeroplane' ], description: 'An aeroplane shown twice: flying through still air as seen from the ground, and holding still while the air streams past as seen by the pilot' } )
	},
	{
		id: 'vel-car-forces',
		title: 'Forces on a car',
		text: 'At a steady speed the forces on the car cancel in pairs, with the <span class="naz-c2">ground pushing up</span> as hard as <span class="naz-c1">weight</span> pulls down and the <span class="naz-c0">push of the driven wheels</span> matching the <span class="naz-c5">drag of the air</span>, which grows with the square of the speed as you move the slider.',
		controls: [ 'slider' ],
		build: ( container, speed ) => forcesFigure( container, speed, false )
	},
	{
		id: 'vel-plane-forces',
		title: 'Forces on an aeroplane',
		text: 'An aeroplane has no road beneath it, so the upward force that balances its <span class="naz-c1">weight</span> has to come from the air as <span class="naz-c2">lift</span>, while the <span class="naz-c0">thrust</span> of the propeller balances <span class="naz-c5">drag</span>, and at low speed the nose rides higher because the wing must meet the slower air at a steeper angle to make the same lift.',
		controls: [ 'slider' ],
		build: ( container, speed ) => forcesFigure( container, speed, true )
	},
	{
		id: 'vel-plane-wing',
		title: 'The wing in cross-section',
		text: 'Nearly all of that lift is made by the wing, and cutting it where it meets the body shows the <span class="naz-c0">rounded, tapering outline</span> called an airfoil, the shape whose effect on the passing air the remaining chapters work out.',
		build: sectionFigure
	},
	{
		id: 'vel-wing-arrows',
		title: 'Air velocity round an airfoil',
		text: 'Seen from the <span class="naz-c0">wing</span>, the air arrives from the left at a steady speed, and a simulation of the flow shows how the arrows shorten where the air slows in front of the nose, lengthen where it hurries over the curved upper side, and turn everywhere to follow the surface.',
		controls: [ 'slider' ],
		build: ( container, time ) => wingFigure( container, time, Object.assign( { description: 'A wing section in a stream of air, with a lattice of arrows showing the speed and direction of the air round it' }, WING ) )
	},
	{
		id: 'vel-wing-markers',
		title: 'Markers carried by the flow',
		text: 'Lines of markers released together make the differences in speed plain, since each line starts out straight and is bent as the markers passing close above the <span class="naz-c0">airfoil</span> run ahead of those passing below it, and you can click anywhere in the stream to drop a <span class="naz-c1">marker of your own</span>.',
		build: ( container ) => wingFigure( container, null, Object.assign( { markers: true, description: 'Vertical lines of markers released into the stream bend as they pass the wing section, those above it running ahead of those below' }, WING ) )
	},
	{
		id: 'vel-wing-symmetric',
		title: 'A symmetric airfoil',
		text: 'An <span class="naz-c0">airfoil</span> with the same curve above and below, set square to the oncoming air and compared here with the dashed outline of the earlier shape, parts the flow evenly, so the markers above and below it keep pace with each other and reach the tail together.',
		build: ( container ) => wingFigure( container, null, { markers: true, thickness: 0.11, camber: 0, angle: 0, ghost: WING, description: 'A symmetric wing section at no angle to the stream: the lines of markers stay mirror images above and below it' } )
	}
];
