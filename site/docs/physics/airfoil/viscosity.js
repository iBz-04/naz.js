// Viscosity and the boundary layer: how neighbouring streams of air share their momentum, why air
// sticks to a surface, and what the thin slowed layer next to a wing does when the pressure rises.
import {
	Scene, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Mesh, Group, ShaderMaterial, MeshBasicMaterial, InstancedBufferGeometry,
	InstancedBufferAttribute, BufferGeometry, BufferAttribute, Float32BufferAttribute, Vector2, Vector3, Vector4, Quaternion, Euler, Color, DoubleSide
} from 'naz.js';
import {
	Figure, ArcBall, Handle, HeadlightMaterial, getStage, palette, withAlpha, shade, label, labelSize, font, line, arrow, arrowPath, feather,
	logLerp, smoothstep, clamp
} from 'naz.js/explain';
import { FluidGrid, FlowMarkers, Diffusion1D, BoundaryLayer, AirfoilFlow, ParticleGas, createParticlePoints, lennardJones, ROCKET } from 'naz.js/explain/sim';

const TAU = Math.PI * 2;
const SPEED_RANGE = 1.25; // the speed drawn in the lightest colour of the map, in units of the free stream
const WALL = '#8A8A8A', WALL_INK = '#333333';

// --- the colour map as pixels ------------------------------------------------------------

let _lut = null, _strip = null;

/**
 * The speed colour map as 256 RGB triples, for fields that are coloured on the CPU.
 *
 * @return {Uint8ClampedArray} 768 values.
 */
function speedLut() {

	if ( _lut ) return _lut;
	_lut = new Uint8ClampedArray( 768 );
	const a = new Color(), b = new Color(), n = ROCKET.length - 1;
	for ( let i = 0; i < 256; i ++ ) {

		const x = i / 255 * n, k = Math.min( n - 1, Math.floor( x ) );
		a.set( ROCKET[ k ] ).lerp( b.set( ROCKET[ k + 1 ] ), x - k );
		const hex = a.getHex();
		_lut[ 3 * i ] = hex >> 16;
		_lut[ 3 * i + 1 ] = ( hex >> 8 ) & 255;
		_lut[ 3 * i + 2 ] = hex & 255;

	}

	return _lut;

}

/**
 * The colour map as a canvas one pixel high, to stretch into a scale bar.
 *
 * @return {HTMLCanvasElement}
 */
function speedStrip() {

	if ( _strip ) return _strip;
	_strip = document.createElement( 'canvas' );
	_strip.width = 256;
	_strip.height = 1;
	const ctx = _strip.getContext( '2d' ), image = ctx.createImageData( 256, 1 ), lut = speedLut();
	for ( let i = 0; i < 256; i ++ ) {

		image.data[ 4 * i ] = lut[ 3 * i ];
		image.data[ 4 * i + 1 ] = lut[ 3 * i + 1 ];
		image.data[ 4 * i + 2 ] = lut[ 3 * i + 2 ];
		image.data[ 4 * i + 3 ] = 255;

	}

	ctx.putImageData( image, 0, 0 );
	return _strip;

}

/**
 * A scale bar for the speed colours at the bottom of a figure, from still air to the fastest.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Figure} f
 * @param {number} [lift=0] - Distance to raise the bar above its usual place, px.
 * @param {boolean} [paper=false] - The bar lies on the page and not on the dark colours of a field.
 */
function speedBar( ctx, f, lift = 0, paper = false ) {

	const w = Math.min( 210, f.width * 0.34 ), h = 11, x = ( f.width - w ) / 2, y = f.height - h - 14 - lift, size = labelSize( 14 );
	ctx.save();
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, 3 );
	ctx.clip();
	ctx.drawImage( speedStrip(), x, y, w, h );
	ctx.restore();
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, 3 );
	ctx.lineWidth = 1;
	ctx.strokeStyle = paper ? '#777777' : 'rgba(255,255,255,0.75)';
	ctx.stroke();
	const color = paper ? palette().muted : '#ffffff', halo = paper ? 0 : 2.5;
	label( ctx, 'still', x - 7, y + h / 2 + 0.5, { color, size, align: 'right', halo, haloColor: 'rgba(20,10,30,0.55)' } );
	label( ctx, 'fast', x + w + 7, y + h / 2 + 0.5, { color, size, align: 'left', halo, haloColor: 'rgba(40,20,20,0.45)' } );

}

// --- pieces drawn on the GPU straight from a fluid's state ----------------------------------

const STATE_GLSL = /* glsl */`
precision highp sampler2D;
uniform sampler2D uState;
uniform float uH;
vec4 stateAt( ivec2 i ) { return texelFetch( uState, clamp( i, ivec2( 0 ), textureSize( uState, 0 ) - 1 ), 0 ); }
vec4 stateLerp( vec2 p ) {
	vec2 q = p - 0.5, f = fract( q );
	ivec2 i = ivec2( floor( q ) );
	return mix( mix( stateAt( i ), stateAt( i + ivec2( 1, 0 ) ), f.x ), mix( stateAt( i + ivec2( 0, 1 ) ), stateAt( i + 1 ), f.x ), f.y );
}
// velocity at a point in simulation units, from the staggered faces
vec2 velocityAt( vec2 p ) {
	vec2 q = p / uH;
	return vec2( stateLerp( vec2( q.x + 0.5, q.y ) ).r, stateLerp( vec2( q.x, q.y + 0.5 ) ).g );
}
`;

/**
 * A lattice of velocity arrows over a fluid, each as long as the air there is fast. The arrows are
 * laid out and drawn by the GPU from the fluid's own texture, so nothing is read back.
 *
 * @param {FluidGrid} fluid
 * @param {Object} [o]
 * @param {number} [o.columns=40]
 * @param {number} [o.rows=20]
 * @param {number|string} [o.color=0xffffff]
 * @param {number} [o.opacity=0.8]
 * @param {number} [o.pixelRatio=1]
 * @return {Mesh} With `sync()`, to call after the fluid has stepped, and `uniforms.uReach`, the
 *     length in device pixels of the arrow for unit speed.
 */
function flowArrows( fluid, { columns = 40, rows = 20, color = 0xffffff, opacity = 0.8, pixelRatio = 1 } = {} ) {

	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( [ 0, - 1, 0, 1, - 1, 0, 1, 1, 0, 0, - 1, 0, 1, 1, 0, 0, 1, 0 ], 3 ) );
	const anchors = new Float32Array( columns * rows * 2 );
	for ( let j = 0; j < rows; j ++ ) for ( let i = 0; i < columns; i ++ ) {

		anchors[ ( j * columns + i ) * 2 ] = ( i + 0.5 ) / columns * fluid.width;
		anchors[ ( j * columns + i ) * 2 + 1 ] = ( j + 0.5 ) / rows * fluid.height;

	}

	geometry.setAttribute( 'anchor', new InstancedBufferAttribute( anchors, 2 ) );
	geometry.instanceCount = columns * rows;
	const c = new Color( color );
	const material = new ShaderMaterial( {
		uniforms: {
			uState: { value: fluid.supported ? fluid.texture : null },
			uH: { value: fluid.h },
			uReach: { value: 12 },
			uColor: { value: new Vector4( c.r, c.g, c.b, opacity ) },
			uPixel: { value: pixelRatio },
			resolution: { value: new Vector2( 1, 1 ) }
		},
		vertexShader: STATE_GLSL + /* glsl */`
			attribute vec2 anchor;
			uniform float uReach, uPixel;
			uniform vec2 resolution;
			varying vec2 vAt;
			varying float vLength;
			void main() {
				vec2 vel = velocityAt( anchor );
				float speed = length( vel );
				vec2 dir = speed > 1e-5 ? vel / speed : vec2( 1.0, 0.0 );
				float len = speed * uReach, pad = 2.0 * uPixel, across = 4.0 * uPixel + pad;
				vec2 at = vec2( mix( - pad, len + pad, position.x ), position.y * across );
				vec2 px = dir * ( at.x - 0.5 * len ) + vec2( - dir.y, dir.x ) * at.y;
				vec4 clip = projectionMatrix * modelViewMatrix * vec4( anchor, 0.0, 1.0 );
				clip.xy += px * 2.0 / resolution * clip.w;
				gl_Position = clip;
				vAt = at;
				vLength = len;
			}
		`,
		fragmentShader: /* glsl */`
			uniform vec4 uColor;
			uniform float uPixel;
			varying vec2 vAt;
			varying float vLength;
			float toSegment( vec2 p, vec2 a, vec2 b ) {
				vec2 pa = p - a, ba = b - a;
				return length( pa - ba * clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 ) );
			}
			void main() {
				vec2 p = vec2( vAt.x, abs( vAt.y ) );
				float head = min( 0.45 * vLength, 3.6 * uPixel );
				float d = min( toSegment( p, vec2( 0.0 ), vec2( max( vLength, 1e-3 ), 0.0 ) ), toSegment( p, vec2( vLength, 0.0 ), vec2( vLength - head, 0.8 * head ) ) );
				float a = uColor.a * ( 1.0 - smoothstep( 0.55 * uPixel - 0.5, 0.55 * uPixel + 0.5, d ) ) * smoothstep( 0.6 * uPixel, 3.0 * uPixel, vLength );
				gl_FragColor = vec4( uColor.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor = vec4( gl_FragColor.rgb * a, a );
			}
		`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false,
		depthWrite: false,
		side: DoubleSide
	} );
	material.userData.nazResolution = true;
	const mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.renderOrder = 3;
	mesh.sync = () => {

		material.uniforms.uState.value = fluid.texture;

	};

	return mesh;

}

/**
 * The profile of the streamwise speed across a fluid at one station, as a line that leans
 * downstream by the speed at each height. It is drawn by the GPU from the fluid's texture.
 *
 * @param {FluidGrid} fluid
 * @param {number} x - The station, in simulation units.
 * @param {Object} [o]
 * @param {number} [o.reach=0.2] - How far the line leans for unit speed, in simulation units.
 * @param {number} [o.width=2.5] - Line width in CSS pixels.
 * @param {number|string} [o.color=0xffffff]
 * @param {number} [o.pixelRatio=1]
 * @return {Mesh} With `sync()`, to call after the fluid has stepped.
 */
function speedProfile( fluid, x, { reach = 0.2, width = 2.5, color = 0xffffff, pixelRatio = 1 } = {} ) {

	const n = fluid.ny, position = new Float32Array( n * 6 ), index = [];
	for ( let j = 0; j < n; j ++ ) {

		position.set( [ j, - 1, 0, j, 1, 0 ], j * 6 );
		if ( j < n - 1 ) index.push( 2 * j, 2 * j + 1, 2 * j + 3, 2 * j, 2 * j + 3, 2 * j + 2 );

	}

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( position, 3 ) );
	geometry.setIndex( index );
	const c = new Color( color );
	const material = new ShaderMaterial( {
		uniforms: {
			uState: { value: fluid.supported ? fluid.texture : null },
			uH: { value: fluid.h },
			uStation: { value: Math.round( x / fluid.h ) },
			uReach: { value: reach },
			uWidth: { value: width * pixelRatio },
			uColor: { value: new Vector4( c.r, c.g, c.b, 1 ) },
			resolution: { value: new Vector2( 1, 1 ) }
		},
		vertexShader: STATE_GLSL + /* glsl */`
			uniform float uStation, uReach, uWidth;
			uniform vec2 resolution;
			varying float vAcross;
			vec4 point( float j ) {
				float u = stateAt( ivec2( int( uStation ), int( j ) ) ).r;
				return projectionMatrix * modelViewMatrix * vec4( uStation * uH + u * uReach, ( j + 0.5 ) * uH, 0.0, 1.0 );
			}
			void main() {
				float top = float( textureSize( uState, 0 ).y ) - 1.0;
				vec4 here = point( position.x ), below = point( max( position.x - 1.0, 0.0 ) ), above = point( min( position.x + 1.0, top ) );
				vec2 along = normalize( ( above.xy - below.xy ) * resolution );
				float side = 0.5 * uWidth + 1.0;
				here.xy += vec2( - along.y, along.x ) * position.y * side * 2.0 / resolution * here.w;
				gl_Position = here;
				vAcross = position.y * side;
			}
		`,
		fragmentShader: /* glsl */`
			uniform vec4 uColor;
			uniform float uWidth;
			varying float vAcross;
			void main() {
				float a = clamp( 0.5 * uWidth + 0.5 - abs( vAcross ), 0.0, 1.0 );
				gl_FragColor = vec4( uColor.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor = vec4( gl_FragColor.rgb * a, a );
			}
		`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false,
		depthWrite: false,
		side: DoubleSide
	} );
	material.userData.nazResolution = true;
	const mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.renderOrder = 4;
	mesh.sync = () => {

		material.uniforms.uState.value = fluid.texture;

	};

	return mesh;

}

// --- the wind tunnel most figures of the first half share -------------------------------------

/**
 * A figure of air flowing through a two-dimensional tunnel, solved on the GPU, with the speed
 * as colour, velocity arrows, streak lines and speed profiles as asked for.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label - Accessible description.
 * @param {Object} o.glsl - The fluid's hooks: `init`, `inflow`, `solid`, `force`, `uniforms`.
 * @param {HTMLElement} [o.slider] - Element for a viscosity slider; without it the viscosity is fixed.
 * @param {number} [o.viscosity=0.5] - Viscosity as a slider position, 0 to 1 over three powers of ten.
 * @param {number} [o.nx=256]
 * @param {number} [o.ny=128]
 * @param {string} [o.boundaryX='channel']
 * @param {number} [o.aspect=2]
 * @param {Array<number>} [o.view] - The part of the tunnel shown, as [ x0, x1 ]; defaults to all of it.
 * @param {boolean} [o.field=true] - Colour the air by its speed.
 * @param {boolean} [o.arrows=true]
 * @param {Array<Array<number>>} [o.sources] - Points that release streak lines.
 * @param {Array<number>} [o.profiles] - Stations at which to draw the speed profile.
 * @param {number} [o.timeScale=0.35] - Simulated seconds per second.
 * @param {number} [o.pressureIterations=10]
 * @param {boolean} [o.bar=true] - Draw the scale of the speed colours.
 * @param {number} [o.range] - The speed drawn in the lightest colour, where the air is squeezed to more than the usual.
 * @param {boolean} [o.featherTop=true] - Fade the top edge.
 * @param {boolean} [o.featherBottom=true] - Fade the bottom edge.
 * @param {function(Figure, CanvasRenderingContext2D, function(number):number, function(number):number):void} [o.overlay] -
 *     Draws obstacles and notes over the flow; it receives functions that turn simulation x and y into pixels.
 * @return {Figure}
 */
function tunnel( container, o ) {

	const P = palette(), stage = getStage(), nx = o.nx || 256, ny = o.ny || 128;
	const field = o.field !== false, timeScale = o.timeScale || 0.35;
	const viscosityAt = ( t ) => logLerp( 1e-5, 1e-2, t );
	const fluid = new FluidGrid( {
		renderer: stage.renderer, nx, ny,
		boundaryX: o.boundaryX || 'channel', boundaryY: 'slip',
		viscosity: viscosityAt( o.viscosity ?? 0.5 ), maxSpeed: 2, pressureIterations: o.pressureIterations || 10,
		glsl: o.glsl, uniforms: o.uniforms
	} );
	const x0 = o.view ? o.view[ 0 ] : 0, x1 = o.view ? o.view[ 1 ] : fluid.width;

	const scene = new Scene(), camera = new OrthographicCamera( x0, x1, fluid.height, 0, - 1, 1 );
	let material = null;
	if ( field ) {

		material = fluid.displayMaterial( { mode: 'speed', range: o.range || SPEED_RANGE } );
		const plane = new Mesh( new PlaneGeometry( fluid.width, fluid.height ), material );
		plane.position.set( fluid.width / 2, fluid.height / 2, 0 );
		scene.add( plane );

	}

	const light = field ? 0xffffff : 0x1a1a1a;
	const columns = Math.round( 40 * ( x1 - x0 ) / 2 );
	const arrows = o.arrows !== false ? flowArrows( fluid, { columns: Math.round( columns * fluid.width / ( x1 - x0 ) ), rows: 20, color: light, opacity: field ? 0.72 : 0.85, pixelRatio: stage.pixelRatio } ) : null;
	if ( arrows ) scene.add( arrows );
	const markers = o.sources ? new FlowMarkers( fluid, { sources: o.sources, perSource: 40, history: 48, sampleInterval: 0.03, releaseInterval: 0.09 } ) : null;
	if ( markers ) scene.add( markers.createMesh( { width: 1.3, color: light, opacity: 0.8, pixelRatio: stage.pixelRatio } ) );
	const profiles = ( o.profiles || [] ).map( ( x ) => speedProfile( fluid, x, { color: light, pixelRatio: stage.pixelRatio } ) );
	for ( const p of profiles ) scene.add( p );

	const px = ( x ) => ( x - x0 ) / ( x1 - x0 ) * fig.width, py = ( y ) => ( 1 - y / fluid.height ) * fig.height;
	const stepMarkers = markers ? ( h ) => markers.step( h ) : null;

	const fig = new Figure( container, {
		aspect: o.aspect || 2,
		animated: true,
		resettable: true,
		exclusive: true,
		label: o.label,
		params: { viscosity: o.viscosity ?? 0.5 },
		onParam( f, key, value ) {

			if ( key === 'viscosity' ) fluid.viscosity = viscosityAt( value );

		},
		update( f, dt ) {

			fluid.advance( dt, timeScale, stepMarkers );

		},
		reset() {

			fluid.reset();
			if ( markers ) markers.reset();

		},
		draw( f, ctx ) {

			if ( ! fluid.supported ) {

				label( ctx, 'This device cannot run the simulation.', f.width / 2, f.height / 2, { color: P.c5, size: labelSize( 16 ) } );
				return;

			}

			if ( arrows ) {

				arrows.sync();
				arrows.material.uniforms.uReach.value = 0.82 * f.width / columns * f.pixelRatio; // unit speed spans most of a lattice cell
				arrows.material.uniforms.uPixel.value = f.pixelRatio * Math.min( 1, f.width / 560 );

			}

			for ( const p of profiles ) p.sync();
			f.renderScene( scene, camera );

			// the stations of the profiles: where the air would be if it stood still
			for ( let i = 0; i < profiles.length; i ++ ) line( ctx, px( o.profiles[ i ] ), 0, px( o.profiles[ i ] ), f.height, withAlpha( '#ffffff', 0.55 ), 1, DASH );
			if ( o.overlay ) o.overlay( f, ctx, px, py );
			if ( field && o.bar !== false ) speedBar( ctx, f );
			const edge = Math.round( f.width * 0.025 );
			feather( ctx, f.width, f.height, { left: edge, right: edge, top: o.featherTop === false ? 0 : edge, bottom: o.featherBottom === false ? 0 : edge } );

		}
	} );

	if ( o.slider ) fig.slider( o.slider, 'viscosity', {
		label: 'Viscosity',
		format: ( t ) => `${ Math.round( t * 100 ) } percent of the way from thin to thick`,
		color: P.c2
	} );
	return fig;

}

const DASH = [ 4, 5 ];

/**
 * A grey solid body in a tunnel, as a rounded rectangle with a dark outline.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left, px.
 * @param {number} y - Top, px.
 * @param {number} w
 * @param {number} h
 * @param {number} [r=1.5] - Corner radius, px.
 */
function body( ctx, x, y, w, h, r = 1.5 ) {

	ctx.beginPath();
	ctx.roundRect( x, y, w, h, r );
	ctx.fillStyle = WALL;
	ctx.fill();
	ctx.lineWidth = 1.2;
	ctx.strokeStyle = WALL_INK;
	ctx.stroke();

}

// two streams side by side, the upper one fast and the lower one slow
const SPLIT = {
	init: 'vec4 init( vec2 p ) { return vec4( p.y > 0.5 ? 1.0 : 0.3, 0.0, 0.0, 0.0 ); }',
	inflow: 'vec2 inflow( float y, float t ) { return vec2( y > 0.5 ? 1.0 : 0.3, 0.0 ); }'
};

// a thin sheet of slow air in a fast stream
const SHEET = {
	init: 'vec4 init( vec2 p ) { return vec4( abs( p.y - 0.5 ) < 0.035 ? 0.25 : 1.0, 0.0, 0.0, 0.0 ); }',
	inflow: 'vec2 inflow( float y, float t ) { return vec2( abs( y - 0.5 ) < 0.035 ? 0.25 : 1.0, 0.0 ); }'
};

// a single whirl in still air: the speed rises from nothing at the centre to a peak and dies away outside
const EDDY = {
	init: /* glsl */`vec4 init( vec2 p ) {
		vec2 d = p - vec2( 1.0, 0.5 );
		float r2 = max( dot( d, d ), 1e-7 ), a2 = 0.0064;
		float f = 0.1254 * ( 1.0 - exp( - r2 / a2 ) ) / r2 * exp( - r2 / 0.1 );
		return vec4( - d.y * f, d.x * f, 0.0, 0.0 );
	}`
};

const UNIFORM = 'vec4 init( vec2 p ) { return vec4( 1.0, 0.0, 0.0, 0.0 ); }';
const PLATE = { x0: 0.34, x1: 0.68, half: 1.2 / 128 }; // a thin plate edge-on to the stream, two cells thick
const BLOCK = { x0: 0.46, x1: 0.57, y0: 0.445, y1: 0.555 };
const glslNumber = ( v ) => v.toFixed( 6 );
const PLATE_GLSL = {
	init: UNIFORM,
	solid: `float solid( vec2 p ) { return p.x > ${ glslNumber( PLATE.x0 ) } && p.x < ${ glslNumber( PLATE.x1 ) } && abs( p.y - 0.5 ) < ${ glslNumber( PLATE.half ) } ? 1.0 : 0.0; }`
};
const BLOCK_GLSL = {
	init: UNIFORM,
	solid: `float solid( vec2 p ) { return p.x > ${ glslNumber( BLOCK.x0 ) } && p.x < ${ glslNumber( BLOCK.x1 ) } && p.y > ${ glslNumber( BLOCK.y0 ) } && p.y < ${ glslNumber( BLOCK.y1 ) } ? 1.0 : 0.0; }`
};

const drawPlate = ( f, ctx, px, py ) => body( ctx, px( PLATE.x0 ), py( 0.5 + PLATE.half ), px( PLATE.x1 ) - px( PLATE.x0 ), py( 0.5 - PLATE.half ) - py( 0.5 + PLATE.half ) );
const drawBlock = ( f, ctx, px, py ) => body( ctx, px( BLOCK.x0 ), py( BLOCK.y1 ), px( BLOCK.x1 ) - px( BLOCK.x0 ), py( BLOCK.y0 ) - py( BLOCK.y1 ), 2 );

// --- a bottle of two liquids ----------------------------------------------------------------

/**
 * A glass bottle lying on its side, filled with two liquids in layers that mix by diffusion.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} rateEl - Element for the slider of the rate of mixing.
 * @return {Figure}
 */
function bottleFigure( container, rateEl ) {

	const P = palette(), CELLS = 128;
	const sim = new Diffusion1D( { cells: CELLS, length: 1, diffusivity: 1 } );
	const fill = () => {

		for ( let i = 0; i < CELLS; i ++ ) sim.value[ i ] = 0.5 - 0.5 * Math.tanh( ( i + 0.5 - CELLS / 2 ) / 1.5 ); // cell 0 is the bottom: the denser, red liquid

	};

	fill();
	const strip = document.createElement( 'canvas' );
	strip.width = 1;
	strip.height = CELLS;
	const sctx = strip.getContext( '2d' ), image = sctx.createImageData( 1, CELLS );
	const channels = ( color ) => {

		const hex = new Color( color ).lerp( new Color( '#ffffff' ), 0.12 ).getHex();
		return [ hex >> 16, ( hex >> 8 ) & 255, hex & 255 ];

	};

	const A = channels( P.c3 ), B = channels( P.c5 ); // the liquid on top and the one below

	// the outline of the bottle in its own units: x along the axis from the mouth, y from the axis, body radius 1
	const LENGTH = 6.6, NECK = 0.33, NECK_END = 0.75, SHOULDER_END = 2.5, WALL_T = 0.05;
	const outline = ( ctx, ox, oy, s, inset, begin = true ) => {

		const r = 1 - inset, n = NECK - inset, c = 0.2 - inset * 0.5, end = LENGTH - inset;
		if ( begin ) ctx.beginPath();
		ctx.moveTo( ox + inset * s, oy - n * s );
		ctx.lineTo( ox + NECK_END * s, oy - n * s );
		ctx.bezierCurveTo( ox + ( NECK_END + 0.75 ) * s, oy - n * s, ox + ( SHOULDER_END - 0.95 ) * s, oy - r * s, ox + SHOULDER_END * s, oy - r * s );
		ctx.lineTo( ox + ( end - c ) * s, oy - r * s );
		ctx.quadraticCurveTo( ox + end * s, oy - r * s, ox + end * s, oy - ( r - c ) * s );
		ctx.lineTo( ox + end * s, oy + ( r - c ) * s );
		ctx.quadraticCurveTo( ox + end * s, oy + r * s, ox + ( end - c ) * s, oy + r * s );
		ctx.lineTo( ox + SHOULDER_END * s, oy + r * s );
		ctx.bezierCurveTo( ox + ( SHOULDER_END - 0.95 ) * s, oy + r * s, ox + ( NECK_END + 0.75 ) * s, oy + n * s, ox + NECK_END * s, oy + n * s );
		ctx.lineTo( ox + inset * s, oy + n * s );
		ctx.closePath();

	};

	let shading = null, shadedFor = 0;
	const fig = new Figure( container, {
		aspect: 3.3,
		animated: true,
		resettable: true,
		fixedStep: 1 / 120,
		label: 'A bottle on its side holding a blue liquid above a red one, which mix into each other across the boundary between them',
		params: { rate: 0.5 },
		step( f, h ) {

			// the scheme stays free of ripples while D dt / dx² is at most one, so a large step is split
			const D = logLerp( 0.0001, 0.004, f.params.rate ), r = D * h * CELLS * CELLS, n = Math.max( 1, Math.ceil( r ) );
			sim.diffusivity = D;
			for ( let k = 0; k < n; k ++ ) sim.step( h / n );

		},
		reset: fill,
		draw( f, ctx ) {

			// the bottle keeps clear of the buttons in the two bottom corners
			const cap = 0.62, s = Math.min( ( f.width - 100 ) / ( LENGTH + cap - 0.14 ), ( f.height - 8 ) / 2 ), ox = 50 + ( cap - 0.14 ) * s, oy = f.height / 2;
			if ( shadedFor !== s * 4096 + oy ) {

				// a round body is darker towards its edges and carries a band of light along it
				shadedFor = s * 4096 + oy;
				shading = ctx.createLinearGradient( 0, oy - s, 0, oy + s );
				shading.addColorStop( 0, 'rgba(0,0,0,0.2)' );
				shading.addColorStop( 0.1, 'rgba(0,0,0,0.03)' );
				shading.addColorStop( 0.15, 'rgba(255,255,255,0)' );
				shading.addColorStop( 0.21, 'rgba(255,255,255,0.34)' );
				shading.addColorStop( 0.29, 'rgba(255,255,255,0)' );
				shading.addColorStop( 0.72, 'rgba(0,0,0,0)' );
				shading.addColorStop( 1, 'rgba(0,0,0,0.2)' );

			}

			// the liquids: one pixel per cell of the simulation, stretched across the inside of the bottle
			const d = image.data;
			for ( let i = 0; i < CELLS; i ++ ) {

				const v = sim.value[ CELLS - 1 - i ], k = 4 * i; // row 0 of the strip is the top
				d[ k ] = A[ 0 ] + ( B[ 0 ] - A[ 0 ] ) * v;
				d[ k + 1 ] = A[ 1 ] + ( B[ 1 ] - A[ 1 ] ) * v;
				d[ k + 2 ] = A[ 2 ] + ( B[ 2 ] - A[ 2 ] ) * v;
				d[ k + 3 ] = 255;

			}

			sctx.putImageData( image, 0, 0 );
			ctx.save();
			outline( ctx, ox, oy, s, WALL_T );
			ctx.clip();
			ctx.imageSmoothingEnabled = true;
			ctx.drawImage( strip, ox, oy - ( 1 - WALL_T ) * s, LENGTH * s, 2 * ( 1 - WALL_T ) * s );
			ctx.fillStyle = shading;
			ctx.fillRect( ox, oy - s, LENGTH * s, 2 * s );
			ctx.restore();

			// the glass: a wall with an outer and an inner edge
			outline( ctx, ox, oy, s, 0 );
			outline( ctx, ox, oy, s, WALL_T, false );
			ctx.fillStyle = 'rgba(214,224,228,0.9)';
			ctx.fill( 'evenodd' );
			outline( ctx, ox, oy, s, 0 );
			ctx.lineWidth = 1.3;
			ctx.strokeStyle = '#8C979C';
			ctx.stroke();
			outline( ctx, ox, oy, s, WALL_T );
			ctx.lineWidth = 0.8;
			ctx.strokeStyle = 'rgba(90,100,110,0.55)';
			ctx.stroke();

			// the screw cap, with the ridges of its grip shaded round the curve
			const cw = cap * s, ch = ( NECK + 0.13 ) * s, cx = ox - cw + 0.14 * s;
			ctx.beginPath();
			ctx.roundRect( cx, oy - ch, cw, 2 * ch, 0.07 * s );
			ctx.fillStyle = '#7B7F82';
			ctx.fill();
			ctx.save();
			ctx.clip();
			const ridges = 13;
			for ( let i = 0; i < ridges; i ++ ) {

				// ridges evenly spaced round a cylinder bunch together towards its edges
				const a0 = - Math.PI / 2 + Math.PI * i / ridges, a1 = a0 + Math.PI / ridges * 0.55;
				const y0 = oy + Math.sin( a0 ) * ch, y1 = oy + Math.sin( a1 ) * ch, lit = 0.5 + 0.5 * Math.cos( ( a0 + a1 ) / 2 + 0.5 );
				ctx.fillStyle = lit > 0.75 ? 'rgba(255,255,255,0.34)' : lit > 0.45 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.16)';
				ctx.fillRect( cx + 0.05 * s, y0, cw - 0.1 * s, y1 - y0 );

			}

			ctx.restore();
			ctx.beginPath();
			ctx.roundRect( cx, oy - ch, cw, 2 * ch, 0.07 * s );
			ctx.lineWidth = 1.3;
			ctx.strokeStyle = '#4A4D50';
			ctx.stroke();

		}
	} );
	fig.slider( rateEl, 'rate', { label: 'Rate of mixing', format: ( t ) => `${ Math.round( t * 100 ) } percent of the way from slow to fast`, color: P.c4 } );
	return fig;

}

// --- two molecules ---------------------------------------------------------------------------

/**
 * A picture of a molecule of two atoms, drawn once and reused at any angle.
 *
 * @param {string} color
 * @return {HTMLCanvasElement} 128 px square, with the molecule 100 px long across its middle.
 */
function moleculeSprite( color ) {

	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = 128;
	const ctx = canvas.getContext( '2d' ), light = shade( color, 1.32 ), dark = shade( color, 0.62 );
	for ( const cx of [ 43, 85 ] ) {

		const g = ctx.createRadialGradient( cx - 9, 53, 3, cx, 64, 29 );
		g.addColorStop( 0, light );
		g.addColorStop( 0.55, color );
		g.addColorStop( 1, shade( color, 0.8 ) );
		ctx.beginPath();
		ctx.arc( cx, 64, 28, 0, TAU );
		ctx.fillStyle = g;
		ctx.fill();
		ctx.lineWidth = 2.5;
		ctx.strokeStyle = dark;
		ctx.stroke();

	}

	return canvas;

}

/**
 * Two molecules that pull on each other from a distance and push each other away up close; the
 * orange one is thrown past the blue one from wherever it is dragged to.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function moleculesFigure( container ) {

	const P = palette(), ASPECT = 1.75, MID = 0.5 / ASPECT; // lengths are fractions of the figure's width
	const SIGMA = 0.075, EPSILON = 0.012, SPEED = 0.3, HOME = 0.36, TRAIL = 360;
	const sprites = [ moleculeSprite( P.c3 ), moleculeSprite( P.c1 ) ];
	const trails = [ new Float32Array( TRAIL * 2 ), new Float32Array( TRAIL * 2 ) ];
	const s = { phase: 0, clock: 0, x1: HOME, y1: MID, u1: 0, v1: 0, x2: 0, y2: 0, u2: 0, v2: 0, spin1: 0.4, spin2: 1.1, force: 0, count: 0, tick: 0 };
	const handle = new Handle( {
		x: 0.82, y: MID - 0.115,
		limit( p, f ) {

			p.x = clamp( p.x, 0.62, 0.93 );
			p.y = clamp( p.y, 0.07, f.height / f.width - 0.07 );
			return p;

		}
	} );

	const rest = () => {

		s.phase = 0;
		s.clock = 0;
		s.x1 = HOME;
		s.y1 = MID;
		s.u1 = s.v1 = s.u2 = s.v2 = s.force = 0;
		s.x2 = handle.x;
		s.y2 = handle.y;
		s.count = 0;

	};

	rest();

	const fig = new Figure( container, {
		aspect: ASPECT,
		animated: true,
		fixedStep: 1 / 240,
		label: 'Two molecules passing each other: their paths bend together while they are a little apart and bounce away when they come very close',
		reset: rest,
		step( f, h ) {

			s.spin1 += 1.9 * h;
			s.spin2 -= 2.6 * h;
			if ( handle.active ) {

				rest();
				return;

			}

			s.clock += h;
			if ( s.phase === 0 ) {

				s.x2 = handle.x;
				s.y2 = handle.y;
				if ( s.clock > 0.9 ) {

					s.phase = 1;
					s.clock = 0;
					s.u2 = - SPEED;

				}

				return;

			}

			if ( s.phase === 2 ) {

				if ( s.clock > 0.5 ) rest();
				return;

			}

			// the force between the two, positive when it pushes them apart, acts along the line joining them
			const n = 4, dt = h / n;
			for ( let k = 0; k < n; k ++ ) {

				const dx = s.x2 - s.x1, dy = s.y2 - s.y1, r = Math.hypot( dx, dy );
				s.force = lennardJones( r, EPSILON, SIGMA );
				const ax = s.force * dx / r, ay = s.force * dy / r;
				s.u1 -= ax * dt;
				s.v1 -= ay * dt;
				s.u2 += ax * dt;
				s.v2 += ay * dt;
				s.x1 += s.u1 * dt;
				s.y1 += s.v1 * dt;
				s.x2 += s.u2 * dt;
				s.y2 += s.v2 * dt;

			}

			if ( ++ s.tick % 4 === 0 && s.count < TRAIL ) {

				trails[ 0 ][ 2 * s.count ] = s.x1;
				trails[ 0 ][ 2 * s.count + 1 ] = s.y1;
				trails[ 1 ][ 2 * s.count ] = s.x2;
				trails[ 1 ][ 2 * s.count + 1 ] = s.y2;
				s.count ++;

			}

			const out = ( x, y ) => x < - 0.08 || x > 1.08 || y < - 0.08 || y > 1 / ASPECT + 0.08;
			if ( s.clock > 6 || ( out( s.x1, s.y1 ) && out( s.x2, s.y2 ) ) || ( out( s.x2, s.y2 ) && Math.hypot( s.u1, s.v1 ) < 0.02 ) ) {

				s.phase = 2;
				s.clock = 0;

			}

		},
		draw( f, ctx ) {

			const W = f.width, size = SIGMA * W * 1.28, alpha = handle.active ? 1 : s.phase === 0 ? smoothstep( 0, 0.3, s.clock ) : s.phase === 2 ? 1 - smoothstep( 0, 0.45, s.clock ) : 1;

			// the straight path the thrown molecule would keep to if the other were not there
			line( ctx, handle.x * W + 34, handle.y * W, 0, handle.y * W, withAlpha( P.ink, 0.3 ), 1.2, DASH );

			ctx.globalAlpha = alpha;
			for ( let m = 0; m < 2; m ++ ) {

				if ( s.count < 2 ) break;
				const t = trails[ m ];
				ctx.beginPath();
				ctx.moveTo( t[ 0 ] * W, t[ 1 ] * W );
				for ( let i = 1; i < s.count; i ++ ) ctx.lineTo( t[ 2 * i ] * W, t[ 2 * i + 1 ] * W );
				ctx.lineTo( ( m ? s.x2 : s.x1 ) * W, ( m ? s.y2 : s.y1 ) * W );
				ctx.lineWidth = 2.2;
				ctx.strokeStyle = withAlphaCached( m ? P.c1 : P.c3 );
				ctx.stroke();

			}

			// the force on each molecule: towards the other while they attract, away once they repel
			const dx = s.x2 - s.x1, dy = s.y2 - s.y1, r = Math.hypot( dx, dy ) || 1, pull = s.force < 0;
			const reach = Math.min( 0.085, Math.abs( s.force ) * 0.07 ) * W * ( pull ? 1 : - 1 ), from = 0.55 * SIGMA * W;
			if ( s.phase === 1 && Math.abs( reach ) > 3 ) {

				const ux = dx / r, uy = dy / r, color = pull ? P.c2 : P.c5, o = pull ? from : - from;
				arrow( ctx, s.x1 * W + ux * o, s.y1 * W + uy * o, s.x1 * W + ux * ( o + reach ), s.y1 * W + uy * ( o + reach ), color, ARROW );
				arrow( ctx, s.x2 * W - ux * o, s.y2 * W - uy * o, s.x2 * W - ux * ( o + reach ), s.y2 * W - uy * ( o + reach ), color, ARROW );

			}

			ctx.globalAlpha = 1;
			const strength = s.phase === 1 ? smoothstep( 0.05, 0.4, Math.abs( s.force ) ) : 0, text = labelSize( 17 );
			label( ctx, 'pulling together', 14, 8 + text * 0.6, { color: P.c2, size: text, align: 'left', alpha: pull ? strength : 0 } );
			label( ctx, 'pushing apart', 14, 8 + text * 0.6, { color: P.c5, size: text, align: 'left', alpha: pull ? 0 : strength } );

			for ( let m = 0; m < 2; m ++ ) {

				ctx.save();
				ctx.globalAlpha = alpha;
				ctx.translate( ( m ? s.x2 : s.x1 ) * W, ( m ? s.y2 : s.y1 ) * W );
				ctx.rotate( m ? s.spin2 : s.spin1 );
				ctx.drawImage( sprites[ m ], - size / 2, - size / 2, size, size );
				ctx.restore();

			}

			// a dashed ring marks the molecule that can be dragged, while it waits to be thrown
			const ring = handle.active || handle.hover ? 1 : s.phase === 0 ? alpha : 0;
			if ( ring > 0 ) {

				ctx.globalAlpha = ring;
				ctx.beginPath();
				ctx.arc( handle.x * W, handle.y * W, Math.max( 26, SIGMA * W * 0.78 ), 0, TAU );
				ctx.setLineDash( RING );
				ctx.lineWidth = 1.6;
				ctx.strokeStyle = withAlpha( P.ink, 0.6 );
				ctx.stroke();
				ctx.setLineDash( NONE );
				ctx.globalAlpha = 1;

			}

		}
	} );
	fig.addHandle( handle );
	return fig;

}

const ARROW = { width: 4, headWidth: 12, headLength: 11 }, RING = [ 3, 4 ], NONE = [];
const _trailColors = {};

/** A colour at the opacity of a trail, made once per colour. */
function withAlphaCached( hex ) {

	return _trailColors[ hex ] || ( _trailColors[ hex ] = withAlpha( hex, 0.45 ) );

}

// --- gases of many molecules ---------------------------------------------------------------------

const _p = /*@__PURE__*/ new Vector3();

/**
 * Where a point of a turned model lands in a figure.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {Quaternion} quaternion - Orientation of the model.
 * @param {Camera} camera
 * @param {number} w - Width of the view, px.
 * @param {number} h
 * @param {{x: number, y: number}} out
 * @return {{x: number, y: number}} out
 */
function toScreen( x, y, z, quaternion, camera, w, h, out ) {

	_p.set( x, y, z ).applyQuaternion( quaternion ).project( camera );
	out.x = ( _p.x * 0.5 + 0.5 ) * w;
	out.y = ( - _p.y * 0.5 + 0.5 ) * h;
	return out;

}

const _a = { x: 0, y: 0 }, _b = { x: 0, y: 0 };
const EDGES = [ 0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7 ]; // pairs of corners, numbered by their bits

/**
 * The twelve edges of a box of a turned model, as dashed lines.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<number>} lo - Minimum corner.
 * @param {Array<number>} hi - Maximum corner.
 * @param {Quaternion} quaternion
 * @param {Camera} camera
 * @param {number} w
 * @param {number} h
 * @param {string} color
 */
function dashedBox( ctx, lo, hi, quaternion, camera, w, h, color ) {

	for ( let e = 0; e < 24; e += 2 ) {

		const a = EDGES[ e ], b = EDGES[ e + 1 ];
		toScreen( a & 1 ? hi[ 0 ] : lo[ 0 ], a & 2 ? hi[ 1 ] : lo[ 1 ], a & 4 ? hi[ 2 ] : lo[ 2 ], quaternion, camera, w, h, _a );
		toScreen( b & 1 ? hi[ 0 ] : lo[ 0 ], b & 2 ? hi[ 1 ] : lo[ 1 ], b & 4 ? hi[ 2 ] : lo[ 2 ], quaternion, camera, w, h, _b );
		line( ctx, _a.x, _a.y, _b.x, _b.y, color, 1.2, DASH );

	}

}

/**
 * A gas whose upper half starts out drifting faster than its lower half; the mean velocity of
 * the molecules in each half is drawn as an arrow, and the two arrows grow alike as molecules
 * cross from one half to the other and collide there.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function gasLayersFigure( container ) {

	const P = palette(), N = 6000, RADIUS = 0.016, FAST = 0.75, SLOW = 0.15;
	const gas = new ParticleGas( { count: N, dimensions: 3, radius: RADIUS, boundary: [ 'periodic', 'wall', 'periodic' ], speed: 1 } );
	const points = createParticlePoints( N, { radius: RADIUS, color: P.c3, highlightColor: P.c5 } );
	const lower = new Float32Array( N ), mean = [ FAST, SLOW ];
	const scene = new Scene(), group = new Group();
	group.add( points );
	scene.add( group );
	const camera = new PerspectiveCamera( 30, 1, 0.1, 50 );
	camera.position.set( 0, 0, 6.3 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.1, - 0.16, 0 ) ) } );
	const TOP = [[ - 1, 0, - 1 ], [ 1, 1, 1 ]], BOTTOM = [[ - 1, - 1, - 1 ], [ 1, 0, 1 ]];
	const blue = shade( P.c3, 0.85 ), red = shade( P.c5, 0.9 ), shaft = { width: 6, headWidth: 16, headLength: 15 };

	const start = () => {

		gas.randomize( 1 );
		for ( let i = 0; i < N; i ++ ) gas.velocity[ 3 * i ] += gas.position[ 3 * i + 1 ] > 0 ? FAST : SLOW;
		mean[ 0 ] = FAST;
		mean[ 1 ] = SLOW;

	};

	start();

	const fig = new Figure( container, {
		aspect: 1.3,
		animated: true,
		resettable: true,
		exclusive: true,
		control,
		fixedStep: 1 / 120,
		label: 'A box of gas whose upper half drifts faster than its lower half, with an arrow for the mean velocity of each half; the arrows become equal as the molecules mix',
		reset: start,
		step( f, h ) {

			gas.step( h );
			let n0 = 0, n1 = 0, s0 = 0, s1 = 0;
			for ( let i = 0; i < N; i ++ ) {

				if ( gas.position[ 3 * i + 1 ] > 0 ) {

					n0 ++;
					s0 += gas.velocity[ 3 * i ];

				} else {

					n1 ++;
					s1 += gas.velocity[ 3 * i ];

				}

			}

			const k = 1 - Math.exp( - h / 0.25 ); // a short average steadies the arrows against the thermal noise
			mean[ 0 ] += ( s0 / Math.max( n0, 1 ) - mean[ 0 ] ) * k;
			mean[ 1 ] += ( s1 / Math.max( n1, 1 ) - mean[ 1 ] ) * k;

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			camera.aspect = W / H;
			camera.updateProjectionMatrix();
			group.quaternion.copy( control.quaternion );
			for ( let i = 0; i < N; i ++ ) lower[ i ] = gas.position[ 3 * i + 1 ] > 0 ? 0 : 1;
			points.update( gas.position, lower );
			f.renderScene( scene, camera );

			const q = control.quaternion;
			dashedBox( ctx, BOTTOM[ 0 ], BOTTOM[ 1 ], q, camera, W, H, red );
			dashedBox( ctx, TOP[ 0 ], TOP[ 1 ], q, camera, W, H, blue );

			const scale = Math.min( 1, W / 560 );
			shaft.width = 6 * scale;
			shaft.headWidth = 16 * scale;
			shaft.headLength = 15 * scale;
			for ( let m = 0; m < 2; m ++ ) {

				const y = m ? - 0.5 : 0.5, reach = mean[ m ] * 1.25;
				toScreen( - reach / 2, y, 0, q, camera, W, H, _a );
				toScreen( reach / 2, y, 0, q, camera, W, H, _b );
				arrowPath( ctx, _a.x, _a.y, _b.x, _b.y, shaft );
				ctx.lineWidth = 3;
				ctx.strokeStyle = P.paper;
				ctx.stroke();
				ctx.fillStyle = P.ink;
				ctx.fill();

			}

		}
	} );
	return fig;

}

/**
 * A gas blown along over a surface that is rough on the scale of its molecules. Molecules that
 * strike the surface leave it in a direction set by the slope they happened to hit, so the wind
 * they carried is lost; arrows show the mean velocity at several heights.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function roughSurfaceFigure( container ) {

	const P = palette(), N = 5000, RADIUS = 0.016, FLOOR = - 0.62, WIND = 0.7, SLABS = 6, SHOWN = 36;
	const gas = new ParticleGas( { count: N, dimensions: 3, radius: RADIUS, min: [ - 1, FLOOR, - 1 ], max: [ 1, 1, 1 ], boundary: [ 'periodic', 'wall', 'periodic' ], speed: 1 } );
	const points = createParticlePoints( N, { radius: RADIUS, color: '#B9BDC2', highlightColor: P.c5 } );
	const struck = new Float32Array( N ).fill( 9 ), glow = new Float32Array( N ), recent = new Int32Array( SHOWN ).fill( - 1 );
	const mean = new Float32Array( SLABS ), sum = new Float32Array( SLABS ), tally = new Int32Array( SLABS );
	let next = 0, steps = 0;

	// the surface: a sum of waves that repeats across the box, so that it has no seam
	const K = Math.PI, BASE = - 0.3;
	const height = ( x, z ) => BASE + 0.085 * Math.sin( 3 * K * x + 1 ) * Math.cos( 2 * K * z ) + 0.07 * Math.sin( 5 * K * x + 4 * K * z + 2 ) + 0.055 * Math.cos( 4 * K * x - 7 * K * z ) + 0.04 * Math.sin( 9 * K * z + 0.5 ) * Math.sin( 6 * K * x );
	const geometry = new PlaneGeometry( 2, 2, 110, 110 );
	geometry.rotateX( - Math.PI / 2 );
	const at = geometry.attributes.position;
	for ( let i = 0; i < at.count; i ++ ) at.setY( i, height( at.getX( i ), at.getZ( i ) ) );
	geometry.computeVertexNormals();
	const ground = new Mesh( geometry, new HeadlightMaterial( { color: '#BDBDBD', strength: 0.75, cap: 'none' } ) );

	const scene = new Scene(), group = new Group();
	group.add( ground, points );
	scene.add( group );
	const camera = new PerspectiveCamera( 30, 1, 0.1, 50 );
	camera.position.set( 0, 0, 6.3 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.5, - 0.5, 0 ) ) } );
	const LO = [ - 1, FLOOR, - 1 ], HI = [ 1, 1, 1 ], shaft = { width: 5, headWidth: 14, headLength: 13 }, thin = { width: 1.6, headWidth: 6, headLength: 6 };

	const start = () => {

		gas.randomize( 1 );
		const x = gas.position, v = gas.velocity;
		for ( let i = 0; i < N; i ++ ) {

			const floor = height( x[ 3 * i ], x[ 3 * i + 2 ] ) + RADIUS;
			if ( x[ 3 * i + 1 ] < floor ) x[ 3 * i + 1 ] = floor + ( 1 - RADIUS - floor ) * ( ( x[ 3 * i + 1 ] - FLOOR ) / ( floor - FLOOR ) );
			v[ 3 * i ] += WIND * clamp( ( x[ 3 * i + 1 ] - BASE ) / ( 1 - BASE ), 0, 1 );

		}

		struck.fill( 9 );
		recent.fill( - 1 );
		for ( let k = 0; k < SLABS; k ++ ) mean[ k ] = WIND * ( k + 0.5 ) / SLABS;

	};

	start();

	const fig = new Figure( container, {
		aspect: 1.3,
		animated: true,
		resettable: true,
		exclusive: true,
		control,
		fixedStep: 1 / 120,
		label: 'Molecules of a gas blown over a rough surface; those that have just struck it are red and fly off in scattered directions, and arrows show the wind falling to nothing at the surface',
		reset: start,
		step( f, h ) {

			gas.step( h );
			const x = gas.position, v = gas.velocity, e = 1e-3;
			let top = 0, topCount = 0, energy = 0;
			sum.fill( 0 );
			tally.fill( 0 );
			for ( let i = 0; i < N; i ++ ) {

				const px = x[ 3 * i ], py = x[ 3 * i + 1 ], pz = x[ 3 * i + 2 ], under = height( px, pz );
				struck[ i ] += h;
				if ( py < under + RADIUS ) {

					// bounce off the slope under the molecule like a ball off a hard hillside
					let nx = - ( height( px + e, pz ) - height( px - e, pz ) ) / ( 2 * e ), nz = - ( height( px, pz + e ) - height( px, pz - e ) ) / ( 2 * e );
					const l = 1 / Math.hypot( nx, 1, nz );
					nx *= l;
					nz *= l;
					const dot = v[ 3 * i ] * nx + v[ 3 * i + 1 ] * l + v[ 3 * i + 2 ] * nz;
					if ( dot < 0 ) {

						v[ 3 * i ] -= 2 * dot * nx;
						v[ 3 * i + 1 ] -= 2 * dot * l;
						v[ 3 * i + 2 ] -= 2 * dot * nz;
						struck[ i ] = 0;
						recent[ next ] = i;
						next = ( next + 1 ) % SHOWN;

					}

					x[ 3 * i + 1 ] = under + RADIUS;

				}

				if ( py > 0.84 ) {

					top += v[ 3 * i ];
					topCount ++;

				}

				const slab = Math.min( SLABS - 1, Math.max( 0, Math.floor( ( py - BASE ) / ( 1 - BASE ) * SLABS ) ) );
				sum[ slab ] += v[ 3 * i ];
				tally[ slab ] ++;
				energy += v[ 3 * i ] * v[ 3 * i ] + v[ 3 * i + 1 ] * v[ 3 * i + 1 ] + v[ 3 * i + 2 ] * v[ 3 * i + 2 ];

			}

			// the air far above keeps blowing: the topmost molecules are pushed, all alike, until their mean speed is the wind's
			const push = ( WIND - top / Math.max( topCount, 1 ) ) * ( 1 - Math.exp( - h / 0.1 ) );
			for ( let i = 0; i < N; i ++ ) if ( x[ 3 * i + 1 ] > 0.84 ) v[ 3 * i ] += push;

			// the work done by that push would slowly heat the gas, so its temperature is held
			if ( ++ steps % 30 === 0 ) {

				const cool = Math.sqrt( 1.12 / ( energy / N ) );
				for ( let i = 0; i < 3 * N; i ++ ) v[ i ] *= cool;

			}

			const k = 1 - Math.exp( - h / 0.6 );
			for ( let j = 0; j < SLABS; j ++ ) if ( tally[ j ] > 0 ) mean[ j ] += ( sum[ j ] / tally[ j ] - mean[ j ] ) * k;

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, q = control.quaternion;
			camera.aspect = W / H;
			camera.updateProjectionMatrix();
			group.quaternion.copy( q );
			for ( let i = 0; i < N; i ++ ) glow[ i ] = 1 - smoothstep( 0.05, 0.4, struck[ i ] );
			points.update( gas.position, glow );
			f.renderScene( scene, camera );
			dashedBox( ctx, LO, HI, q, camera, W, H, withAlphaCached( P.ink ) );

			// the molecules that struck the surface most recently, each with its velocity
			const x = gas.position, v = gas.velocity;
			for ( let k = 0; k < SHOWN; k ++ ) {

				const i = recent[ k ];
				if ( i < 0 || struck[ i ] > 0.4 ) continue;
				toScreen( x[ 3 * i ], x[ 3 * i + 1 ], x[ 3 * i + 2 ], q, camera, W, H, _a );
				toScreen( x[ 3 * i ] + v[ 3 * i ] * 0.14, x[ 3 * i + 1 ] + v[ 3 * i + 1 ] * 0.14, x[ 3 * i + 2 ] + v[ 3 * i + 2 ] * 0.14, q, camera, W, H, _b );
				ctx.globalAlpha = 1 - smoothstep( 0.15, 0.4, struck[ i ] );
				arrow( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thin );

			}

			ctx.globalAlpha = 1;

			// the mean velocity at each height, drawn on the near face of the box
			const scale = Math.min( 1, W / 560 );
			shaft.width = 5 * scale;
			shaft.headWidth = 14 * scale;
			shaft.headLength = 13 * scale;
			for ( let j = 0; j < SLABS; j ++ ) {

				const y = BASE + ( j + 0.5 ) / SLABS * ( 1 - BASE ), reach = mean[ j ] * 1.1;
				if ( Math.abs( reach ) < 0.03 ) continue;
				toScreen( - 1, y, 1, q, camera, W, H, _a );
				toScreen( - 1 + reach, y, 1, q, camera, W, H, _b );
				arrowPath( ctx, _a.x, _a.y, _b.x, _b.y, shaft );
				ctx.lineWidth = 3;
				ctx.strokeStyle = P.paper;
				ctx.stroke();
				ctx.fillStyle = P.ink;
				ctx.fill();

			}

		}
	} );
	return fig;

}

// --- the boundary layer over a flat wall ----------------------------------------------------------

/**
 * Marches a boundary layer forward in time until it has stopped changing.
 *
 * @param {BoundaryLayer} layer
 * @param {number} [time=8] - Time to march through, in which the outer flow crosses the wall more than twice.
 * @return {BoundaryLayer}
 */
function settle( layer, time = 8 ) {

	for ( let t = 0; t < time; t += 0.1 ) layer.step( 0.1 );
	return layer;

}

let _plate = null;

/** The steady boundary layer on a flat plate with no pressure gradient, solved once for the figures that share it. */
const plateLayer = () => _plate || ( _plate = settle( new BoundaryLayer() ) );

/**
 * A canvas that holds a boundary layer's speed as colours, one pixel per cell of the simulation.
 *
 * @param {BoundaryLayer} layer
 * @return {{canvas: HTMLCanvasElement, paint: function():void}} Call `paint` after the layer has changed.
 */
function layerImage( layer ) {

	const canvas = document.createElement( 'canvas' );
	canvas.width = layer.nx;
	canvas.height = layer.ny;
	const ctx = canvas.getContext( '2d' ), image = ctx.createImageData( layer.nx, layer.ny ), lut = speedLut();
	const paint = () => {

		const { nx, ny, u } = layer, d = image.data;
		for ( let j = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++ ) {

			const c = 3 * Math.round( clamp( Math.abs( u[ j * nx + i ] ) / SPEED_RANGE, 0, 1 ) * 255 ), k = 4 * ( ( ny - 1 - j ) * nx + i );
			d[ k ] = lut[ c ];
			d[ k + 1 ] = lut[ c + 1 ];
			d[ k + 2 ] = lut[ c + 2 ];
			d[ k + 3 ] = 255;

		}

		ctx.putImageData( image, 0, 0 );

	};

	paint();
	return { canvas, paint };

}

const LAYER_EDGE = [ 7, 6 ], DOTS = [ 1.5, 4 ], WHITE_ARROW = { width: 1.4, headWidth: 6, headLength: 6 };

/**
 * Draws a boundary layer into a rectangle whose bottom edge is the wall: the speed as colour and,
 * as asked for, the edge of the layer and the profile of the velocity at a row of stations.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {BoundaryLayer} layer
 * @param {HTMLCanvasElement} picture - The layer's speed as colours, from `layerImage`.
 * @param {number} x - Left of the rectangle, px.
 * @param {number} y - Top.
 * @param {number} w
 * @param {number} h
 * @param {boolean} edge - Draw the height at which the air has 99 percent of the outer speed.
 * @param {boolean} profiles - Draw velocity profiles.
 * @param {string} edgeColor
 */
function drawLayer( ctx, layer, picture, x, y, w, h, edge, profiles, edgeColor ) {

	const { nx, ny, dx, dy } = layer, length = nx * dx, tall = ( ny - 1 ) * dy;
	ctx.imageSmoothingEnabled = true;
	// the picture's pixels are cells, so its outer half pixels lie outside the rectangle
	ctx.save();
	ctx.beginPath();
	ctx.rect( x, y, w, h );
	ctx.clip();
	ctx.drawImage( picture, x - 0.5 * w / nx, y - 0.5 * h / ( ny - 1 ), w + w / nx, h + h / ( ny - 1 ) );
	ctx.restore();

	if ( edge ) {

		ctx.beginPath();
		for ( let i = 2; i < nx; i ++ ) {

			const px = x + i * dx / length * w, py = y + h - layer.thickness( i ) / tall * h;
			i === 2 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

		}

		ctx.setLineDash( LAYER_EDGE );
		ctx.lineWidth = 2;
		ctx.strokeStyle = edgeColor;
		ctx.stroke();
		ctx.setLineDash( NONE );

	}

	if ( ! profiles ) return;
	const count = w < 500 ? 6 : 11, pitch = w / count, reach = pitch * 0.74, rows = h < 130 ? 6 : 10;
	WHITE_ARROW.headWidth = WHITE_ARROW.headLength = h < 130 ? 4.5 : 6;
	for ( let s = 0; s < count; s ++ ) {

		const i = Math.min( nx - 1, Math.round( ( s + 0.12 ) / count * nx ) + 2 ), px = x + ( s + 0.12 ) * pitch, outer = layer.outer( i * dx );
		line( ctx, px, y, px, y + h, 'rgba(255,255,255,0.8)', 1.2 );
		for ( let r = 1; r <= rows; r ++ ) {

			const j = Math.round( r / ( rows + 0.5 ) * ( ny - 1 ) ), u = layer.u[ j * nx + i ], py = y + h - j / ( ny - 1 ) * h;
			if ( Math.abs( u ) * reach > 7 ) arrow( ctx, px, py, px + u * reach, py, 'rgba(255,255,255,0.8)', WHITE_ARROW );
			else if ( Math.abs( u ) * reach > 1 ) line( ctx, px, py, px + u * reach, py, 'rgba(255,255,255,0.8)', 1.4 );

		}

		// the slope of the profile at the wall, which is the grip of the air on the wall, as a dotted tangent
		const shear = layer.wallShear( i ), rise = shear > outer / tall ? outer / shear : tall;
		line( ctx, px, y + h, px + shear * rise * reach, y + h - rise / tall * h, '#ffffff', 1.8, DOTS );
		ctx.beginPath();
		for ( let j = 0; j < ny; j ++ ) {

			const qx = px + layer.u[ j * nx + i ] * reach, qy = y + h - j / ( ny - 1 ) * h;
			j === 0 ? ctx.moveTo( qx, qy ) : ctx.lineTo( qx, qy );

		}

		ctx.lineWidth = 2.6;
		ctx.strokeStyle = '#ffffff';
		ctx.stroke();

	}

}

/**
 * The wall under a boundary layer: a grey slab with a dark top edge.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y - Top of the wall, px.
 * @param {number} w
 * @param {number} [h=9]
 */
function drawWall( ctx, x, y, w, h = 9 ) {

	ctx.fillStyle = WALL;
	ctx.fillRect( x, y, w, h );
	line( ctx, x, y, x + w, y, WALL_INK, 1.5 );

}

/**
 * A still picture of the steady boundary layer on a flat plate.
 *
 * @param {HTMLElement} container
 * @param {boolean} edge - Mark the edge of the layer.
 * @param {boolean} profiles - Draw velocity profiles.
 * @param {string} description - Accessible description.
 * @return {Figure}
 */
function layerFigure( container, edge, profiles, description ) {

	const P = palette(), layer = plateLayer(), picture = layerImage( layer ), edgeColor = P.c3;
	return new Figure( container, {
		aspect: 3.2,
		label: description,
		draw( f, ctx ) {

			const h = f.height - 40, m = Math.round( f.width * 0.025 );
			drawLayer( ctx, layer, picture.canvas, 0, 0, f.width, h, edge, profiles, edgeColor );
			drawWall( ctx, 0, h, f.width );
			feather( ctx, f.width, h + 9, { left: m, right: m, top: m } );
			speedBar( ctx, f, - 8, true );

		}
	} );

}

/**
 * The boundary layer under an outer flow that speeds up or slows down along the wall, with the
 * pressure that goes with it drawn underneath.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} gradientEl - Element for the slider of the pressure gradient.
 * @return {Figure}
 */
function gradientFigure( container, gradientEl ) {

	const P = palette(), STEEPEST = 0.14;
	let gradient = 0, parted = 3; // the rise of pressure per unit length, and where the layer leaves the wall
	// Under a separated layer the pressure stops rising, so the outer flow is held at the speed it had where the wall
	// shear fell to zero; `held` is the distance over which the pressure has gone on changing, with a rounded corner.
	const ROUND = 0.12, held = ( x ) => parted - ROUND * Math.log( 1 + Math.exp( ( parted - x ) / ROUND ) );
	const outer = ( x ) => Math.sqrt( Math.max( 0.05, 1 - 2 * gradient * held( x ) ) );
	const layer = new BoundaryLayer( { outer } ), length = layer.nx * layer.dx;
	gradient = - 0.056;
	settle( layer, 6 );
	const picture = layerImage( layer );
	const strip = document.createElement( 'canvas' );
	strip.width = layer.nx;
	strip.height = 1;
	const sctx = strip.getContext( '2d' ), image = sctx.createImageData( layer.nx, 1 );
	const high = new Color( P.c5 ).getHex(), low = new Color( P.c3 ).getHex();
	const pressureAt = ( x ) => gradient * ( held( x ) - length / 2 ); // relative to the middle of the wall

	const fig = new Figure( container, {
		aspect: typeof window !== 'undefined' && window.innerWidth < 500 ? 1.5 : 1.9,
		animated: true,
		fixedStep: 1 / 60,
		label: 'A boundary layer with velocity profiles above a strip that shows the pressure along the wall; when the pressure rises downstream the layer thickens and its grip on the wall falls to nothing',
		params: { gradient: 0.7 },
		onParam( f, key, value ) {

			if ( key === 'gradient' ) {

				gradient = ( 0.5 - value ) * 2 * STEEPEST;
				// the layer grows afresh under the new pressure: a pocket of stalled air left over from a
				// steeper rise would otherwise stay where it was
				parted = length;
				layer.reset();

			}

		},
		step( f, h ) {

			// The thin-layer equations have a spike in the upward velocity where the layer leaves the wall, so that
			// velocity is limited before each step, and the steps are taken one at a time and capped in number.
			const v = layer.v;
			for ( let left = h * 2, k = 0; left > 1e-4 && k < 24; k ++ ) {

				for ( let i = 0; i < v.length; i ++ ) v[ i ] = v[ i ] > 0.4 ? 0.4 : v[ i ] < - 0.4 ? - 0.4 : v[ i ];
				const d = Math.min( left, layer.maxStep() );
				if ( ! ( d > 1e-5 ) ) {

					layer.reset(); // never reached in testing: a guard against a runaway
					parted = length;
					break;

				}

				layer.step( d );
				left -= d;

			}

			let found = length;
			for ( let i = 6; i < layer.nx; i ++ ) if ( layer.wallShear( i ) <= 0 ) {

				found = i * layer.dx;
				break;

			}

			parted += ( found - parted ) * ( 1 - Math.exp( - h / 0.5 ) );

		},
		draw( f, ctx ) {

			const W = f.width, m = Math.round( W * 0.025 ), top = Math.round( f.height * 0.52 ), gap = 34, low0 = top + 9 + gap, lowH = f.height - low0 - 12;
			picture.paint();
			drawLayer( ctx, layer, picture.canvas, 0, 0, W, top, true, true, P.c3 );
			drawWall( ctx, 0, top, W );

			// the pressure along the wall: red where it is higher than in the middle, blue where it is lower
			const d = image.data;
			for ( let i = 0; i < layer.nx; i ++ ) {

				const p = pressureAt( i * layer.dx ), c = p > 0 ? high : low;
				d[ 4 * i ] = c >> 16;
				d[ 4 * i + 1 ] = ( c >> 8 ) & 255;
				d[ 4 * i + 2 ] = c & 255;
				d[ 4 * i + 3 ] = 255 * Math.min( 1, Math.abs( p ) / ( STEEPEST * length / 2 ) ) * 0.62;

			}

			sctx.putImageData( image, 0, 0 );
			ctx.drawImage( strip, 0, low0, W, lowH );
			// lines of equal pressure, a fixed step of pressure apart
			const stepP = STEEPEST * length / 2 / 4;
			let before = Math.floor( pressureAt( 0 ) / stepP );
			for ( let i = 1; i < layer.nx; i ++ ) {

				const p = pressureAt( i * layer.dx ), now = Math.floor( p / stepP );
				if ( now !== before ) line( ctx, i / layer.nx * W, low0, i / layer.nx * W, low0 + lowH, withAlphaCached( p > 0 || ( p === 0 && gradient > 0 ) ? P.c5 : P.c3 ), 1.2 );
				before = now;

			}

			drawWall( ctx, 0, low0 + lowH, W, 6 );
			feather( ctx, W, f.height, { left: m, right: m, top: m } );

			const size = labelSize( 15 ), rising = smoothstep( 0.012, 0.03, gradient ), falling = smoothstep( 0.012, 0.03, - gradient );
			label( ctx, 'pressure along the wall', m + 6, low0 + size, { color: P.text, size, align: 'left', halo: 0 } );
			label( ctx, 'rising', W - m - 6, low0 - gap / 2 + 3, { color: P.c5, size, align: 'right', halo: 0, alpha: rising } );
			label( ctx, 'falling', W - m - 6, low0 - gap / 2 + 3, { color: P.c3, size, align: 'right', halo: 0, alpha: falling } );
			label( ctx, 'steady', W - m - 6, low0 - gap / 2 + 3, { color: P.muted, size, align: 'right', halo: 0, alpha: 1 - Math.max( rising, falling ) } );

			// where the grip on the wall has fallen to nothing
			const lost = 1 - smoothstep( length * 0.9, length * 0.97, parted ), sx = parted / length * W;
			if ( lost > 0 ) {

				ctx.globalAlpha = lost;
				line( ctx, sx, top - 2, sx, top + 9 + 7, P.ink, 2 );
				ctx.globalAlpha = 1;
				label( ctx, 'the layer lets go', clamp( sx, 70, W - 150 ), top + 9 + gap / 2 + 3, { color: P.ink, size, halo: 0, alpha: lost * smoothstep( 430, 470, W ) } );

			}

		}
	} );
	fig.slider( gradientEl, 'gradient', {
		label: 'Pressure gradient along the wall',
		format: ( t ) => t < 0.47 ? 'pressure rising downstream' : t > 0.53 ? 'pressure falling downstream' : 'steady pressure',
		color: P.c5
	} );
	return fig;

}

// --- laminar and turbulent profiles ----------------------------------------------------------

/**
 * The velocity profile of a laminar boundary layer on a flat plate, from the similarity equation
 * 2 f''' + f f'' = 0 with f(0) = f'(0) = 0 and f'(∞) = 1.
 *
 * @param {number} n - Samples.
 * @param {number} top - Height of the last sample, in thicknesses of the layer.
 * @return {Float32Array} Speed as a fraction of the outer speed at evenly spaced heights from the wall.
 */
function laminarProfile( n, top ) {

	const out = new Float32Array( n ), EDGE = 4.91, sub = 40; // the similarity height at which the speed reaches 99 percent
	let f = 0, g = 0, k = 0.33206;
	const h = top * EDGE / ( n - 1 ) / sub;
	for ( let i = 0; i < n; i ++ ) {

		out[ i ] = Math.min( 1, g );
		for ( let s = 0; s < sub; s ++ ) {

			// midpoint rule on ( f, f', f'' )
			const f1 = f + 0.5 * h * g, g1 = g + 0.5 * h * k, k1 = k - 0.5 * h * 0.5 * f * k;
			f += h * g1;
			g += h * k1;
			k -= h * 0.5 * f1 * k1;

		}

	}

	return out;

}

/**
 * The mean speed in a turbulent boundary layer in wall units: the law of the wall, which is linear
 * in the thin sublayer and logarithmic above it, with the wake that completes it towards the edge.
 *
 * @param {number} eta - Height as a fraction of the thickness of the layer.
 * @param {number} reynolds - Thickness of the layer in wall units.
 * @return {number} Speed divided by the friction velocity.
 */
function lawOfTheWall( eta, reynolds ) {

	const KAPPA = 0.41, WAKE = 0.45, y = eta * reynolds;
	return Math.log( 1 + KAPPA * y ) / KAPPA + 7.8 * ( 1 - Math.exp( - y / 11 ) - y / 11 * Math.exp( - y / 3 ) ) + 2 * WAKE / KAPPA * Math.sin( Math.PI / 2 * Math.min( eta, 1 ) ) ** 2;

}

/**
 * The mean velocity profile of a turbulent boundary layer.
 *
 * @param {number} n - Samples.
 * @param {number} top - Height of the last sample, in thicknesses of the layer.
 * @param {number} reynolds - Thickness of the layer in wall units.
 * @return {Float32Array} Speed as a fraction of the outer speed at evenly spaced heights from the wall.
 */
function turbulentProfile( n, top, reynolds ) {

	const out = new Float32Array( n ), outer = lawOfTheWall( 1, reynolds );
	for ( let i = 0; i < n; i ++ ) out[ i ] = lawOfTheWall( Math.min( 1, i / ( n - 1 ) * top ), reynolds ) / outer;
	return out;

}

/**
 * The velocity profiles of a laminar and of a turbulent boundary layer of the same thickness, side by side.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function comparisonFigure( container ) {

	const P = palette(), N = 96, TOP = 1.55, REYNOLDS = 500;
	// the rise of speed per thickness at the wall, as a fraction of the outer speed, follows from each law
	const tables = [ laminarProfile( N, TOP ), turbulentProfile( N, TOP, REYNOLDS ) ], slopes = [ 0.33206 * 4.91, REYNOLDS / lawOfTheWall( 1, REYNOLDS ) ];
	const names = [ 'laminar', 'turbulent' ], colors = [ P.c3, P.c1 ], lut = speedLut();
	const pictures = tables.map( ( table ) => {

		const canvas = document.createElement( 'canvas' );
		canvas.width = 1;
		canvas.height = N;
		const ctx = canvas.getContext( '2d' ), image = ctx.createImageData( 1, N );
		for ( let i = 0; i < N; i ++ ) {

			const c = 3 * Math.round( table[ N - 1 - i ] / SPEED_RANGE * 255 );
			image.data.set( [ lut[ c ], lut[ c + 1 ], lut[ c + 2 ], 255 ], 4 * i );

		}

		ctx.putImageData( image, 0, 0 );
		return canvas;

	} );

	return new Figure( container, {
		aspect: 1.75,
		label: 'The velocity profile of a laminar boundary layer beside that of a turbulent one, which is fuller and far steeper at the wall',
		draw( f, ctx ) {

			const W = f.width, size = labelSize( 19 ), w = W * 0.4, h = f.height - size * 2.6 - 16, top = 8, reach = w * 0.74, rows = 9;
			for ( let m = 0; m < 2; m ++ ) {

				const x = W * ( m ? 0.55 : 0.05 ), table = tables[ m ], px = x + w * 0.13;
				ctx.save();
				ctx.beginPath();
				ctx.roundRect( x, top, w, h + 9, 5 );
				ctx.clip();
				ctx.drawImage( pictures[ m ], x, top - 0.5 * h / ( N - 1 ), w, h + h / ( N - 1 ) );
				line( ctx, px, top, px, top + h, 'rgba(255,255,255,0.8)', 1.2 );
				for ( let r = 1; r <= rows; r ++ ) {

					const i = Math.round( r / ( rows + 0.4 ) * ( N - 1 ) ), py = top + h - i / ( N - 1 ) * h;
					arrow( ctx, px, py, px + table[ i ] * reach, py, 'rgba(255,255,255,0.8)', WHITE_ARROW );

				}

				// the tangent at the wall, drawn as far as the right edge of the panel
				const run = Math.min( 1, ( x + w - px ) / reach ), rise = run / slopes[ m ] / TOP * h;
				line( ctx, px, top + h, px + run * reach, top + h - rise, '#ffffff', 1.8, DOTS );
				ctx.beginPath();
				for ( let i = 0; i < N; i ++ ) {

					const qx = px + table[ i ] * reach, qy = top + h - i / ( N - 1 ) * h;
					i === 0 ? ctx.moveTo( qx, qy ) : ctx.lineTo( qx, qy );

				}

				ctx.lineWidth = 3;
				ctx.strokeStyle = '#ffffff';
				ctx.stroke();
				drawWall( ctx, x, top + h, w );
				ctx.restore();
				label( ctx, names[ m ], x + w / 2, top + h + 9 + size * 1.1, { color: colors[ m ], size, halo: 0 } );

			}

		}
	} );

}

// --- the flow round a wing ----------------------------------------------------------------------

const _g = { x: 0, y: 0, u: 0, v: 0, ds: 0, dt: 0 };

/**
 * Position, velocity and the rate of change of the grid coordinates at a point of an airfoil
 * flow given in grid coordinates, interpolated between the nodes without creating anything.
 * `flow.computeVelocity()` must have run since the last step.
 *
 * @param {AirfoilFlow} flow
 * @param {number} s - Outward coordinate.
 * @param {number} t - Angle round the wing.
 * @param {Object} [out]
 * @return {{x: number, y: number, u: number, v: number, ds: number, dt: number}}
 */
function sampleFlow( flow, s, t, out = _g ) {

	const { ns, nt } = flow;
	const fj = clamp( s / flow.ds, 0, ns - 1.0001 ), fi = ( ( t / flow.dth ) % nt + nt ) % nt;
	const j = Math.floor( fj ), i = Math.floor( fi ), a = fj - j, b = fi - i, i1 = ( i + 1 ) % nt;
	const k00 = j * nt + i, k01 = j * nt + i1, k10 = k00 + nt, k11 = k01 + nt;
	const w00 = ( 1 - a ) * ( 1 - b ), w01 = ( 1 - a ) * b, w10 = a * ( 1 - b ), w11 = a * b;
	const mix = ( f ) => f[ k00 ] * w00 + f[ k01 ] * w01 + f[ k10 ] * w10 + f[ k11 ] * w11;
	out.x = mix( flow.x );
	out.y = mix( flow.y );
	out.u = mix( flow.u );
	out.v = mix( flow.v );
	const xs = mix( flow.xs ), ys = mix( flow.ys ), h2 = xs * xs + ys * ys;
	out.ds = ( xs * out.u + ys * out.v ) / h2;
	out.dt = ( - ys * out.u + xs * out.v ) / h2;
	return out;

}

/**
 * A figure of the viscous flow round a wing section: pressure as colour, streak lines released
 * upstream, and as asked for a lattice of velocity arrows or arrows of pressure on the surface.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label - Accessible description.
 * @param {Object} o.shape - Options of the airfoil: `thickness`, `camber`, `trailingEdgeAngle`, `rounding`.
 * @param {number} o.angle - Angle of attack to start at, degrees.
 * @param {HTMLElement} [o.slider] - Element for a slider of the angle of attack.
 * @param {Array<number>} [o.range] - Least and greatest angle of the slider, degrees.
 * @param {Array<number>} o.view - Centre x, centre y and width of the view, in chords, with the wind blowing to the right.
 * @param {number} [o.aspect=1.7]
 * @param {Array<number>} o.rake - Streak lines: x of the line they start on, its lowest and highest y, and their number.
 * @param {number} [o.life=3.5] - Time a streak marker lives, in chord transits.
 * @param {boolean} [o.arrows=true] - Draw velocity arrows on a lattice fixed to the wing.
 * @param {boolean} [o.taps=false] - Draw the pressure on the surface as arrows.
 * @param {number} [o.rate=0.5] - Chord transits per second.
 * @return {Figure}
 */
function wingFigure( container, o ) {

	const P = palette(), DEG = Math.PI / 180;
	const flow = new AirfoilFlow( Object.assign( { reynolds: 1000, radial: 72, around: 128, angle: o.angle * DEG }, o.shape ) );
	flow.computeVelocity();
	const N = flow.ns * flow.nt;
	const geometry = new BufferGeometry(), position = new Float32Array( N * 3 );
	for ( let k = 0; k < N; k ++ ) {

		position[ 3 * k ] = flow.x[ k ] - 0.25;
		position[ 3 * k + 1 ] = flow.y[ k ];

	}

	geometry.setAttribute( 'position', new BufferAttribute( position, 3 ) );
	const colors = new BufferAttribute( new Float32Array( N * 3 ), 3 );
	geometry.setAttribute( 'color', colors );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );
	const scene = new Scene(), mesh = new Mesh( geometry, new MeshBasicMaterial( { vertexColors: true, side: DoubleSide } ) );
	mesh.position.set( 0.25, 0, 0 ); // turned about the quarter chord, so that the wind always blows to the right
	scene.add( mesh );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );
	const paper = new Color( P.paper ), high = new Color( P.c5 ), low = new Color( P.c3 );
	const [ cx, cy, span ] = o.view, [ rakeX, rakeLow, rakeHigh, rakeCount ] = o.rake, LIFE = o.life || 3.5, TRAIL = 70, WAVES = 3;

	// streak markers, kept in grid coordinates; each has a ring of its recent positions in the wing's frame
	const M = rakeCount * WAVES;
	const ms = new Float32Array( M ), mt = new Float32Array( M ), age = new Float32Array( M ), alive = new Uint8Array( M );
	const trail = new Float32Array( M * TRAIL * 2 ), head = new Int32Array( M ), filled = new Int32Array( M );
	const spawn = ( m ) => {

		const y = rakeLow + ( rakeHigh - rakeLow ) * ( m % rakeCount ) / ( rakeCount - 1 ), ca = Math.cos( flow.angle ), sa = Math.sin( flow.angle );
		const g = flow.locate( 0.25 + ( rakeX - 0.25 ) * ca - y * sa, ( rakeX - 0.25 ) * sa + y * ca );
		alive[ m ] = g ? 1 : 0;
		age[ m ] = 0;
		filled[ m ] = 0;
		if ( g ) {

			ms[ m ] = g.s;
			mt[ m ] = g.t;

		}

	};

	const release = () => {

		for ( let m = 0; m < M; m ++ ) {

			spawn( m );
			age[ m ] = - Math.floor( m / rakeCount ) * LIFE / WAVES; // the rake lets go of its markers in waves

		}

	};

	release();

	const moveMarkers = ( dt ) => {

		const far = cx + span / 2 + 0.1, ca = Math.cos( flow.angle ), sa = Math.sin( flow.angle );
		for ( let m = 0; m < M; m ++ ) {

			age[ m ] += dt;
			if ( age[ m ] < 0 || ! alive[ m ] ) {

				if ( age[ m ] > LIFE ) spawn( m );
				continue;

			}

			// a midpoint step in grid coordinates
			sampleFlow( flow, ms[ m ], mt[ m ] );
			sampleFlow( flow, ms[ m ] + 0.5 * dt * _g.ds, mt[ m ] + 0.5 * dt * _g.dt );
			ms[ m ] = Math.max( 0, ms[ m ] + dt * _g.ds );
			mt[ m ] += dt * _g.dt;
			sampleFlow( flow, ms[ m ], mt[ m ] );
			const k = ( m * TRAIL + head[ m ] ) * 2;
			trail[ k ] = _g.x;
			trail[ k + 1 ] = _g.y;
			head[ m ] = ( head[ m ] + 1 ) % TRAIL;
			if ( filled[ m ] < TRAIL ) filled[ m ] ++;
			const downwind = 0.25 + ( _g.x - 0.25 ) * ca + _g.y * sa;
			if ( age[ m ] > LIFE || ms[ m ] > flow.smax * 0.97 || downwind > far ) spawn( m );

		}

	};

	// a lattice of points fixed to the wing, at which to draw the velocity
	const lattice = [];
	if ( o.arrows !== false ) {

		const pitch = span / 22;
		for ( let y = cy - span * 0.6; y <= cy + span * 0.6; y += pitch ) for ( let x = cx - span * 0.75; x <= cx + span * 0.75; x += pitch ) {

			const g = flow.locate( x, y );
			if ( g && g.s > flow.ds * 0.5 ) lattice.push( g.s, g.t );

		}

	}

	// stations round the surface at which to draw the pressure
	const taps = [];
	if ( o.taps ) for ( let k = 0; k < 44; k ++ ) taps.push( Math.round( ( k + 0.5 ) / 44 * flow.nt ) % flow.nt );

	const view = { left: 0, top: 0, scale: 1, ca: 1, sa: 0 };
	const sx = ( x, y ) => ( 0.25 + ( x - 0.25 ) * view.ca - y * view.sa - view.left ) * view.scale;
	const sy = ( x, y ) => ( view.top - ( x - 0.25 ) * view.sa - y * view.ca ) * view.scale;
	const surface = flow.surface(), tapArrow = { width: 1.6, headWidth: 6.5, headLength: 7 };
	let shown = NaN, text = '', target = o.angle * DEG;

	const fig = new Figure( container, {
		aspect: o.aspect || 1.7,
		animated: true,
		resettable: true,
		exclusive: true,
		label: o.label,
		params: { angle: o.angle },
		onParam( f, key, value ) {

			if ( key === 'angle' ) target = value * DEG;

		},
		update( f, dt ) {

			// the wind swings round to a new angle at a limited rate, and the flow follows without starting again
			flow.angle += clamp( target - flow.angle, - 0.25 * dt, 0.25 * dt );
			const before = flow.time;
			flow.advance( dt * ( o.rate || 0.5 ), 6 );
			flow.computeVelocity();
			moveMarkers( flow.time - before );

		},
		reset() {

			flow.reset( target );
			flow.computeVelocity();
			release();

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, halfH = span / 2 * H / W;
			camera.left = cx - span / 2;
			camera.right = cx + span / 2;
			camera.top = cy + halfH;
			camera.bottom = cy - halfH;
			camera.updateProjectionMatrix();
			mesh.rotation.z = - flow.angle;
			view.left = camera.left;
			view.top = camera.top;
			view.scale = W / span;
			view.ca = Math.cos( flow.angle );
			view.sa = - Math.sin( flow.angle );

			const pressure = flow.field( 'pressure' ), c = colors.array;
			for ( let k = 0; k < N; k ++ ) {

				const t = clamp( pressure[ k ] * 2.2, - 1, 1 ), a = Math.pow( Math.abs( t ), 0.8 ), to = t > 0 ? high : low;
				c[ 3 * k ] = paper.r + ( to.r - paper.r ) * a;
				c[ 3 * k + 1 ] = paper.g + ( to.g - paper.g ) * a;
				c[ 3 * k + 2 ] = paper.b + ( to.b - paper.b ) * a;

			}

			colors.needsUpdate = true;
			f.renderScene( scene, camera );

			// velocity arrows: a shaft as long as the air is fast, with a small head
			if ( lattice.length ) {

				const reach = span / 22 * 0.78 * view.scale, headSize = Math.max( 2.5, reach * 0.22 );
				ctx.beginPath();
				for ( let k = 0; k < lattice.length; k += 2 ) {

					sampleFlow( flow, lattice[ k ], lattice[ k + 1 ] );
					const x0 = sx( _g.x, _g.y ), y0 = sy( _g.x, _g.y );
					if ( x0 < - 20 || x0 > W + 20 || y0 < - 20 || y0 > H + 20 ) continue;
					const du = ( _g.u * view.ca - _g.v * view.sa ) * reach, dv = - ( _g.u * view.sa + _g.v * view.ca ) * reach, l = Math.hypot( du, dv );
					if ( l < 1.5 ) continue;
					const x1 = x0 + du, y1 = y0 + dv, hx = du / l * Math.min( headSize, l * 0.5 ), hy = dv / l * Math.min( headSize, l * 0.5 );
					ctx.moveTo( x0, y0 );
					ctx.lineTo( x1, y1 );
					ctx.moveTo( x1 - hx - hy * 0.6, y1 - hy + hx * 0.6 );
					ctx.lineTo( x1, y1 );
					ctx.lineTo( x1 - hx + hy * 0.6, y1 - hy - hx * 0.6 );

				}

				ctx.lineWidth = 1.2;
				ctx.strokeStyle = 'rgba(40,40,40,0.3)';
				ctx.stroke();

			}

			// streak lines, each ending in a dot at the marker itself
			ctx.lineWidth = 1.6;
			for ( let m = 0; m < M; m ++ ) {

				const n = filled[ m ];
				if ( n < 2 || age[ m ] < 0 || ! alive[ m ] ) continue;
				const fade = Math.min( 1, age[ m ] * 4 ) * ( 1 - smoothstep( LIFE * 0.85, LIFE, age[ m ] ) ), start = ( head[ m ] - n + TRAIL ) % TRAIL;
				let lx = 0, ly = 0;
				ctx.beginPath();
				for ( let i = 0; i < n; i ++ ) {

					const k = ( m * TRAIL + ( start + i ) % TRAIL ) * 2;
					lx = sx( trail[ k ], trail[ k + 1 ] );
					ly = sy( trail[ k ], trail[ k + 1 ] );
					i === 0 ? ctx.moveTo( lx, ly ) : ctx.lineTo( lx, ly );

				}

				ctx.globalAlpha = 0.5 * fade;
				ctx.strokeStyle = P.ink;
				ctx.stroke();
				ctx.globalAlpha = fade;
				ctx.beginPath();
				ctx.arc( lx, ly, 2.4, 0, TAU );
				ctx.fillStyle = P.ink;
				ctx.fill();

			}

			ctx.globalAlpha = 1;

			// the wing itself, with its chord line and the point it turns about
			ctx.beginPath();
			for ( let i = 0; i < surface.length; i += 2 ) i === 0 ? ctx.moveTo( sx( surface[ i ], surface[ i + 1 ] ), sy( surface[ i ], surface[ i + 1 ] ) ) : ctx.lineTo( sx( surface[ i ], surface[ i + 1 ] ), sy( surface[ i ], surface[ i + 1 ] ) );
			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.lineWidth = 1.8;
			ctx.strokeStyle = '#444444';
			ctx.stroke();
			line( ctx, sx( 0.03, 0 ), sy( 0.03, 0 ), sx( 0.97, 0 ), sy( 0.97, 0 ), 'rgba(70,55,0,0.45)', 1 );

			// the pressure on the surface: arrows press on it where the pressure is high and pull away where it is low
			for ( let k = 0; k < taps.length; k ++ ) {

				const i = taps[ k ], p = clamp( pressure[ i ], - 0.9, 0.9 ), hh = Math.sqrt( flow.h2[ i ] ), nx = flow.xs[ i ] / hh, ny = flow.ys[ i ] / hh;
				const reach = Math.abs( p ) * 0.34, x = flow.x[ i ] + nx * 0.012, y = flow.y[ i ] + ny * 0.012;
				if ( reach * view.scale < 8 ) continue;
				if ( p > 0 ) arrow( ctx, sx( x + nx * reach, y + ny * reach ), sy( x + nx * reach, y + ny * reach ), sx( x, y ), sy( x, y ), '#333333', tapArrow );
				else arrow( ctx, sx( x, y ), sy( x, y ), sx( x + nx * reach, y + ny * reach ), sy( x + nx * reach, y + ny * reach ), '#333333', tapArrow );

			}

			const m = Math.round( W * 0.05 );
			feather( ctx, W, H, { left: m, right: m, top: m * 0.7, bottom: m * 0.7 } );

			// the angle of attack, in a pill at the bottom
			const degrees = Math.round( flow.angle / DEG * 10 ) / 10;
			if ( degrees !== shown ) {

				shown = degrees;
				text = `angle of attack ${ degrees.toFixed( 1 ).replace( '-', '−' ) }°`;

			}

			const size = labelSize( 17 );
			ctx.font = font( size );
			const tw = ctx.measureText( text ).width + size * 1.3;
			ctx.beginPath();
			ctx.roundRect( W / 2 - tw / 2, H - size * 2.1, tw, size * 1.7, size * 0.5 );
			ctx.fillStyle = 'rgba(238,229,197,0.88)';
			ctx.fill();
			label( ctx, text, W / 2, H - size * 1.22, { color: '#6F5C17', size, halo: 0 } );

		}
	} );

	if ( o.slider ) {

		const [ least, most ] = o.range;
		fig.slider( o.slider, 'angle', {
			label: 'Angle of attack',
			map: ( t ) => least + t * ( most - least ),
			unmap: ( a ) => ( a - least ) / ( most - least ),
			format: ( t ) => `${ ( least + t * ( most - least ) ).toFixed( 1 ) } degrees`,
			color: P.c0
		} );

	}

	return fig;

}

const WING = { thickness: 0.085, camber: 0, trailingEdgeAngle: 0.22 }; // a symmetric section about a seventh as thick as it is long
const FLAT = { thickness: 0, camber: 0, trailingEdgeAngle: 0, rounding: 0.035 }; // a thin plate with rounded edges

// --- a turbulent boundary layer -------------------------------------------------------------------

const FLOOR = 2.5 / 128; // the wall of the tunnel: a solid strip two cells deep
const TURBULENT = {
	init: `vec4 init( vec2 p ) { return vec4( 1.0 - exp( - max( p.y - ${ glslNumber( FLOOR ) }, 0.0 ) / 0.07 ), 0.0, 0.0, 0.0 ); }`,
	solid: `float solid( vec2 p ) { return p.y < ${ glslNumber( FLOOR ) } ? 1.0 : 0.0; }`,
	// air enters with a layer already slowed by the wall, and with gusts in it that never repeat
	inflow: /* glsl */`vec2 inflow( float y, float t ) {
		float d = max( y - ${ glslNumber( FLOOR ) }, 0.0 ), near = exp( - d / 0.15 );
		float gust = sin( 38.0 * d + 9.0 * t ) * sin( 3.1 * t ) + 0.6 * sin( 67.0 * d - 13.7 * t + 1.3 ) + 0.5 * sin( 21.0 * d + 5.3 * t ) * cos( 1.7 * t );
		return vec2( ( 1.0 - exp( - d / 0.07 ) ) * ( 1.0 + 0.3 * near * gust ), 0.0 );
	}`,
	// three patches just downstream of the inlet that shove the air about, as a trip wire or a rough patch would
	force: /* glsl */`vec2 force( vec2 p, float t ) {
		float d = p.y - ${ glslNumber( FLOOR ) };
		float e0 = exp( - pow( ( p.x - 0.12 ) / 0.035, 2.0 ) - pow( ( d - 0.04 ) / 0.03, 2.0 ) );
		float e1 = exp( - pow( ( p.x - 0.2 ) / 0.04, 2.0 ) - pow( ( d - 0.1 ) / 0.04, 2.0 ) );
		float e2 = exp( - pow( ( p.x - 0.3 ) / 0.05, 2.0 ) - pow( ( d - 0.17 ) / 0.05, 2.0 ) );
		float a = sin( 23.0 * t ) + 0.7 * sin( 37.3 * t + 1.0 ) + 0.5 * sin( 51.7 * t + 2.0 );
		float b = sin( 17.0 * t + 0.4 ) + 0.8 * sin( 29.1 * t ) + 0.4 * sin( 43.3 * t + 2.5 );
		float c = sin( 11.0 * t + 1.9 ) + 0.6 * sin( 19.7 * t + 0.3 );
		return 5.0 * vec2( e1 * b - 0.5 * e2 * c, e0 * a + e2 * c - 0.4 * e1 * a );
	}`
};

// --- figures ---------------------------------------------------------------------------------

export const figures = [
	{
		id: 'visc-two-streams',
		title: 'Two streams side by side',
		text: 'Air that moves fast in the upper half of this tunnel enters next to air that moves slowly in the lower half, and although nothing but air separates them, the arrows show the fast stream being held back and the slow one being dragged along wherever the two touch, the more so the higher the <span class="naz-c2">viscosity</span> is set with the slider.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'Velocity arrows of a fast stream of air above a slow one, which even out where the streams meet',
			glsl: SPLIT, slider: viscosityEl, viscosity: 0.8, field: false
		} )
	},
	{
		id: 'visc-speed-colours',
		title: 'Speed as colour',
		text: 'The same flow is easier to read when the speed of the air is also painted as a colour, from dark for still air to pale for the fastest, because the zone in which the two streams have traded some of their speed then shows as a band of in-between colours that is thin where the air comes in on the left and widens steadily as it travels to the right.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'The fast and the slow stream coloured by speed, with a band of intermediate speed widening downstream',
			glsl: SPLIT, slider: viscosityEl, viscosity: 0.8
		} )
	},
	{
		id: 'visc-bottle',
		title: 'Mixing in a bottle',
		text: 'What happens to the speed is the same thing that happens to two liquids left in layers in a bottle, where the restless molecules of the <span class="naz-c3">blue</span> one wander down and those of the <span class="naz-c5">red</span> one wander up, so that the sharp boundary blurs into a band that grows quickly at first and ever more slowly afterwards, at a pace set here by the <span class="naz-c4">rate of mixing</span>.',
		controls: [ 'slider' ],
		build: bottleFigure
	},
	{
		id: 'visc-momentum-profile',
		title: 'Momentum spreading out',
		text: 'The white curves here plot the speed of the air against height at three stations along the tunnel, leaning further to the right where the air is faster, and they show the step between the two streams being smoothed into the same gentle ramp as the colours in the bottle, slowly when the <span class="naz-c2">viscosity</span> is low and quickly when it is high.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'The two streams coloured by speed with the profile of speed across the tunnel drawn at three stations',
			glsl: SPLIT, slider: viscosityEl, viscosity: 0.7, arrows: false, profiles: [ 0.3, 0.95, 1.6 ]
		} )
	},
	{
		id: 'visc-eddy',
		title: 'A dying eddy',
		text: 'Viscosity acts wherever neighbouring bits of air move at different velocities, in whatever direction, so a whirl of air left to itself in still surroundings hands its motion outwards ring by ring, growing wider and slower until almost nothing is left, which takes a long time in thin air and only moments when the <span class="naz-c2">viscosity</span> is high.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'A single eddy in still air that spreads out and slows down',
			glsl: EDDY, boundaryX: 'closed', slider: viscosityEl, viscosity: 0.5, timeScale: 0.5
		} )
	},
	{
		id: 'visc-plate-wake',
		title: 'A thin plate in the stream',
		text: 'A thin plate held edge-on to the wind hardly blocks it at all, and yet the air that touches the plate is brought to rest, that air slows the air next to it, and a dark sheet of slowed air grows along both faces and trails away behind as a wake that is fat and short-lived when the <span class="naz-c2">viscosity</span> is high and thin and long when it is low.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'Air flowing past a thin plate that lies along the stream, leaving a wake of slowed air behind it',
			glsl: PLATE_GLSL, slider: viscosityEl, viscosity: 0.5, overlay: drawPlate
		} )
	},
	{
		id: 'visc-slow-sheet',
		title: 'A wake healing',
		text: 'Once the plate is out of the way nothing holds the slowed air back any more, so the thin sheet of slow air that enters this tunnel on the left is pulled along by the fast air on both of its sides and fades into the stream as it travels, and with very little <span class="naz-c2">viscosity</span> it lasts long enough to start to waver and roll up instead.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'A thin sheet of slow air in a fast stream that is sped up by the air on either side as it moves downstream',
			glsl: SHEET, slider: viscosityEl, viscosity: 0.7
		} )
	},
	{
		id: 'visc-block',
		title: 'A block in the stream',
		text: 'A blunt block shows the other thing that slowed air does, because the air that has lost its speed along the front and the sides cannot follow the sharp turn round the back, and it gathers there into a pocket where the arrows point upstream, a pocket that sits still behind the block in thick air and is shed as a street of eddies when the <span class="naz-c2">viscosity</span> is turned down.',
		controls: [ 'slider' ],
		build: ( container, viscosityEl ) => tunnel( container, {
			label: 'Air flowing round a square block, with a pocket of reversed flow behind it',
			glsl: BLOCK_GLSL, slider: viscosityEl, viscosity: 0.62, range: 1.7, overlay: drawBlock, pressureIterations: 14
		} )
	},
	{
		id: 'visc-molecules',
		title: 'Two molecules',
		text: 'All of this comes from molecules, which tug on each other gently while they are a little way apart and shove each other away hard when they come very close, as you can see by dragging the <span class="naz-c1">orange</span> molecule up or down and letting it be thrown past the <span class="naz-c3">blue</span> one, first <span class="naz-c2">pulled</span> off its straight dashed course and then, on a close pass, <span class="naz-c5">pushed</span> away while the blue one is knocked into motion.',
		controls: [],
		build: moleculesFigure
	},
	{
		id: 'visc-gas-layers',
		title: 'Molecules crossing between layers',
		text: 'In a gas the molecules of a fast layer and of a slow layer do not stay where they are, because their random thermal motion keeps carrying some from the <span class="naz-c3">upper</span> half into the <span class="naz-c5">lower</span> half and others back, and since each one brings along the drift of the layer it left and passes it on in collisions, the two dark arrows of mean velocity end up the same length.',
		controls: [],
		build: gasLayersFigure
	},
	{
		id: 'visc-rough-surface',
		title: 'Air meeting a surface',
		text: 'Seen at the scale of molecules even a polished surface is a range of hills, so a molecule that strikes it, shown in <span class="naz-c5">red</span>, bounces off in a direction that depends on the slope it happened to hit and has nothing to do with the wind it was part of, which is why the dark arrows of mean velocity shrink towards the surface and the air right at a solid wall does not slide along it at all.',
		controls: [],
		build: roughSurfaceFigure
	},
	{
		id: 'visc-thin-layer',
		title: 'A very thin layer',
		text: 'The viscosity of real air is so small next to the size and speed of a wing that the slowed air forms only a very thin skin, as on this plate, where the streak lines a little way off pass by as if the plate were not there, so to see what goes on inside the skin the next figures magnify the small <span class="naz-c3">dashed region</span> above the front of the plate.',
		controls: [],
		build: ( container ) => {

			const P = palette();
			return tunnel( container, {
				label: 'Air of low viscosity flowing past a thin plate, with a thin layer of slowed air on it and a dashed box above its front part',
				glsl: PLATE_GLSL, viscosity: 0.12, arrows: false,
				sources: Array.from( { length: 12 }, ( _, k ) => [ 0.02, ( k + ( k < 6 ? 0.74 : 0.26 ) ) / 12 ] ),
				overlay( f, ctx, px, py ) {

					drawPlate( f, ctx, px, py );
					ctx.setLineDash( DASH );
					ctx.lineWidth = 3.4;
					ctx.strokeStyle = 'rgba(255,255,255,0.85)';
					ctx.strokeRect( px( PLATE.x0 - 0.012 ), py( 0.5 + PLATE.half + 0.05 ), px( PLATE.x0 + 0.19 ) - px( PLATE.x0 - 0.012 ), py( 0.5 + PLATE.half ) - py( 0.5 + PLATE.half + 0.05 ) );
					ctx.lineWidth = 1.6;
					ctx.strokeStyle = shade( P.c3, 0.8 );
					ctx.strokeRect( px( PLATE.x0 - 0.012 ), py( 0.5 + PLATE.half + 0.05 ), px( PLATE.x0 + 0.19 ) - px( PLATE.x0 - 0.012 ), py( 0.5 + PLATE.half ) - py( 0.5 + PLATE.half + 0.05 ) );
					ctx.setLineDash( NONE );

				}
			} );

		}
	},
	{
		id: 'visc-layer',
		title: 'The boundary layer',
		text: 'Magnified, with the plate along the bottom and its front edge at the left, the skin turns out to be a smooth gradation from air that is at rest on the surface to air that moves at the full speed of the stream, and it is called the boundary layer and thickens along the plate as each layer of air has had more time to slow the one above it.',
		controls: [],
		build: ( container ) => layerFigure( container, false, false, 'The speed of the air above a flat plate as colour: a dark layer of slow air on the plate that thickens downstream' )
	},
	{
		id: 'visc-layer-edge',
		title: 'The edge of the layer',
		text: 'The layer has no sharp top, because the speed creeps up towards that of the free stream without ever quite reaching it, so by convention its <span class="naz-c3">edge</span> is drawn at the height where the air has ninety-nine percent of the outer speed, and for a smooth flow like this one that height grows as the square root of the distance from the front of the plate.',
		controls: [],
		build: ( container ) => layerFigure( container, true, false, 'The boundary layer on a flat plate with a dashed line at the height where the air reaches ninety-nine percent of the outer speed' )
	},
	{
		id: 'visc-layer-profiles',
		title: 'Velocity profiles',
		text: 'The white curve at each station plots speed against height, as the arrows spell out, and the dotted line that touches it at the bottom shows how steeply the speed climbs away from the surface, which is what sets how hard the air rubs on the plate, so the friction is strongest near the front edge, where the tangent leans over furthest, and weakens as the layer thickens.',
		controls: [],
		build: ( container ) => layerFigure( container, true, true, 'Velocity profiles at stations along the boundary layer, each with a dotted tangent at the wall that stands more upright further downstream' )
	},
	{
		id: 'visc-pressure-gradient',
		title: 'Pressure along the wall',
		text: 'The slow air at the bottom of the layer has very little momentum, which makes it sensitive to the pressure along the wall, shown in the lower strip, so that pressure <span class="naz-c3">falling</span> downstream speeds it up and keeps the layer thin, while pressure <span class="naz-c5">rising</span> downstream pushes against it until the dotted tangent stands upright, the air at the wall has stopped, and the layer is about to lift away from the surface.',
		controls: [ 'slider' ],
		build: gradientFigure
	},
	{
		id: 'visc-wing-pressure',
		title: 'Pressure over a wing',
		text: 'A <span class="naz-c0">wing</span> puts its boundary layer through exactly that, since the pressure drops to its <span class="naz-c3">lowest</span> over the front part of the upper surface and has to climb back towards the pressure of the surrounding air by the trailing edge, and raising the angle of attack with the slider deepens the low and makes the climb behind it steeper.',
		controls: [ 'slider' ],
		build: ( container, angleEl ) => wingFigure( container, {
			label: 'The flow round a symmetric wing section with pressure as colour, streak lines and velocity arrows, at an angle of attack set by a slider',
			shape: WING, angle: 4, slider: angleEl, range: [ 0, 14 ], view: [ 0.55, 0.02, 2.5 ], rake: [ - 0.62, - 0.5, 0.5, 15 ]
		} )
	},
	{
		id: 'visc-wing-stall',
		title: 'Separation',
		text: 'At an angle of attack of eighteen degrees the climb is more than the tired air at the bottom of the layer can manage, so it comes to a halt and is driven backwards along the upper surface, as the arrows there show, and the stream that was following the <span class="naz-c0">wing</span> leaves it and passes over a broad region of slow, swirling air, which is what it means for a wing to stall.',
		controls: [],
		build: ( container ) => wingFigure( container, {
			label: 'A close view of the upper surface of a wing at eighteen degrees, where the flow has separated and the air next to the surface moves forwards',
			shape: WING, angle: 18, view: [ 0.52, 0.2, 1.35 ], rake: [ - 0.25, - 0.2, 0.42, 16 ], life: 3, rate: 0.45
		} )
	},
	{
		id: 'visc-turbulent-layer',
		title: 'A turbulent boundary layer',
		text: 'A boundary layer does not stay smooth for ever either, since far enough along a surface, or sooner if something disturbs it, it breaks up into a tangle of eddies of every size that keep sweeping fast air down towards the wall and flinging slow air up and away from it, and the layer is then called turbulent.',
		controls: [],
		build: ( container ) => tunnel( container, {
			label: 'A turbulent boundary layer above a wall, full of eddies that mix fast and slow air',
			glsl: TURBULENT, nx: 384, view: [ 0.4, 2.8 ], aspect: 2.4, viscosity: 0.04, arrows: false, bar: false, featherBottom: false, timeScale: 0.4, range: 1.6, pressureIterations: 12,
			overlay( f, ctx, px, py ) {

				drawWall( ctx, 0, py( FLOOR ), f.width, f.height - py( FLOOR ) );

			}
		} )
	},
	{
		id: 'visc-laminar-turbulent',
		title: 'Laminar and turbulent profiles',
		text: 'Averaged over time, all that stirring gives a <span class="naz-c1">turbulent</span> layer a much fuller profile than a smooth, <span class="naz-c3">laminar</span> one of the same thickness, with fast air reaching down almost to the wall, which makes the dotted tangent lie nearly flat and the friction much higher, but which also gives the air near the wall the momentum to push on against rising pressure and stay attached for longer.',
		controls: [],
		build: comparisonFigure
	},
	{
		id: 'visc-plate-wing',
		title: 'A flat plate as a wing',
		text: 'Even a flat <span class="naz-c0">plate</span> makes lift once it is tilted a few degrees with the slider, as the arrows of pressure on its surface show by pulling outwards more strongly on top than underneath, but the air has to whip round its thin front edge, where the pressure plunges and then climbs back so abruptly that the boundary layer lets go almost at once, and that is the trouble the rounded nose and gentle curves of a real wing section are there to avoid.',
		controls: [ 'slider' ],
		build: ( container, angleEl ) => wingFigure( container, {
			label: 'The flow round a thin flat plate with arrows for the pressure on its surface, at an angle of attack set by a slider',
			shape: FLAT, angle: 0, slider: angleEl, range: [ 0, 5 ], view: [ 0.5, 0, 2.1 ], rake: [ - 0.45, - 0.3, 0.3, 11 ], taps: true, rate: 0.4
		} )
	}
];
