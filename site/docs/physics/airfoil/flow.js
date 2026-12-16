// Seeing the flow: the air round a wing and a plate, then wind made visible by a field of
// grass, by leaves carried along, by arrows and by colour.
import {
	BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group,
	Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial
} from 'naz.js';
import { Figure, Orbit, getStage, palette, withAlpha, label, feather, smoothstep, clamp, logLerp } from 'naz.js/explain';
import { AirfoilFlow, FluidGrid, ROCKET, glslColormap, glslPressureMap, WIND_TURN, WIND_GLSL, createGrass, createLeaves, drawWind, drawLeafTrails, fluidArrows, colorBar } from 'naz.js/explain/sim';

const DOTS = [ 1.5, 3 ];

// --- drawing in 2D -------------------------------------------------------------------------------

/** Outlines, in dots where there is room for them, the small square of the field that each arrow of a lattice speaks for. */
function drawCells( ctx, panel, nx, ny, color ) {

	const cw = panel.w / nx, ch = panel.h / ny, m = Math.min( cw, ch ) * 0.1, roomy = cw > 14;
	ctx.save();
	if ( roomy ) ctx.setLineDash( DOTS );
	ctx.lineWidth = roomy ? 1 : 0.6;
	ctx.strokeStyle = color;
	ctx.beginPath();
	for ( let j = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++ ) ctx.rect( panel.x + i * cw + m, panel.y + j * ch + m, cw - 2 * m, ch - 2 * m );
	ctx.stroke();
	ctx.restore();

}

/** The slider that slows the wind's clock down or speeds it up, the same in every grass figure. */
function timeSlider( fig, element ) {

	return fig.slider( element, 'speed', { label: 'Speed of time', format: ( t ) => `${ ( t * 2 ).toFixed( 1 ) } times`, color: palette().muted } );

}

// --- the figures ---------------------------------------------------------------------------------

/**
 * The flow round a wing section, shown as pressure with markers released in rows upstream.
 */
function wingFigure( container, angleEl ) {

	const P = palette();
	const flow = new AirfoilFlow( { reynolds: 1000, angle: 4 * Math.PI / 180, radial: 72, around: 128 } );
	const N = flow.ns * flow.nt;

	const geometry = new BufferGeometry(), pos = new Float32Array( N * 3 );
	for ( let k = 0; k < N; k ++ ) {

		pos[ 3 * k ] = flow.x[ k ];
		pos[ 3 * k + 1 ] = flow.y[ k ];

	}

	geometry.setAttribute( 'position', new BufferAttribute( pos, 3 ) );
	const pressure = new BufferAttribute( new Float32Array( N ), 1 ).setUsage( DynamicDrawUsage );
	geometry.setAttribute( 'pressure', pressure );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );
	const material = new ShaderMaterial( {
		vertexShader: /* glsl */`
			attribute float pressure;
			varying float vPressure;
			void main() {
				vPressure = pressure;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			varying float vPressure;
			${ glslPressureMap( P.c5, P.c3 ) }
			void main() {
				gl_FragColor = pressureColor( vPressure * 1.7, 0.2, 0.4, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= gl_FragColor.a;
			}`,
		transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: DoubleSide
	} );
	const scene = new Scene(), group = new Group(), mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.position.set( - 0.25, 0, 0 );
	group.position.set( 0.25, 0, 0 ); // the wing pitches about its quarter chord, and the wind stays level
	group.add( mesh );
	scene.add( group );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );
	const wing = flow.surface();

	// markers: rows released together upstream, and a few that the reader drops
	const ROWS = 4, RAKE = 15, FREE = 24, COUNT = ROWS * RAKE + FREE, LIFE = 3.6, KEEP = 56, SAMPLE = 0.03;
	const ms = new Float64Array( COUNT ), mt = new Float64Array( COUNT ), mx = new Float32Array( COUNT ), my = new Float32Array( COUNT );
	const age = new Float32Array( COUNT ).fill( LIFE * 2 ), since = new Float32Array( COUNT );
	const trail = new Float32Array( COUNT * KEEP * 2 ), length = new Int32Array( COUNT ), head = new Int32Array( COUNT );
	const vel = [ 0, 0 ];
	let nextFree = 0;

	function release( m, x, y, at ) {

		const g = flow.locate( x, y );
		if ( ! g ) return false;
		ms[ m ] = g.s;
		mt[ m ] = g.t;
		mx[ m ] = x;
		my[ m ] = y;
		age[ m ] = at;
		length[ m ] = 0;
		since[ m ] = SAMPLE;
		return true;

	}

	function releaseRow( row, at ) {

		const ca = Math.cos( flow.angle ), sa = Math.sin( flow.angle );
		for ( let k = 0; k < RAKE; k ++ ) {

			// the rake stands across the wind, which meets the wing at the angle of attack
			const across = - 0.56 + 1.12 * k / ( RAKE - 1 ) + 0.013;
			release( row * RAKE + k, 0.25 - 1.02 * ca - across * sa, - 1.02 * sa + across * ca, at );

		}

	}

	function restart() {

		for ( let r = 0; r < ROWS; r ++ ) releaseRow( r, - r * LIFE / ROWS );
		for ( let m = ROWS * RAKE; m < COUNT; m ++ ) age[ m ] = LIFE * 2;

	}

	function move( dt ) {

		for ( let m = 0; m < COUNT; m ++ ) {

			if ( age[ m ] >= LIFE ) {

				if ( m < ROWS * RAKE && m % RAKE === 0 ) releaseRow( m / RAKE, age[ m ] - LIFE );
				continue;

			}

			age[ m ] += dt;
			if ( age[ m ] < 0 ) continue;
			flow.gridVelocity( ms[ m ], mt[ m ], vel ); // a midpoint step in the grid's own coordinates
			flow.gridVelocity( ms[ m ] + 0.5 * dt * vel[ 0 ], mt[ m ] + 0.5 * dt * vel[ 1 ], vel );
			ms[ m ] = Math.max( 0, ms[ m ] + dt * vel[ 0 ] );
			mt[ m ] += dt * vel[ 1 ];
			const p = flow.position( ms[ m ], mt[ m ] );
			mx[ m ] = p.x;
			my[ m ] = p.y;
			since[ m ] += dt;
			if ( since[ m ] >= SAMPLE ) {

				since[ m ] = 0;
				head[ m ] = ( head[ m ] + 1 ) % KEEP;
				const k = ( m * KEEP + head[ m ] ) * 2;
				trail[ k ] = p.x;
				trail[ k + 1 ] = p.y;
				if ( length[ m ] < KEEP ) length[ m ] ++;

			}

		}

	}

	// from the wing's coordinates to the figure, through the pitch about the quarter chord
	const view = { ca: 1, sa: 0, left: 0, span: 2.7, halfH: 1, W: 1, H: 1, X: 0, Y: 0 };
	function toScreen( x, y ) {

		const rx = 0.25 + ( x - 0.25 ) * view.ca - y * view.sa, ry = ( x - 0.25 ) * view.sa + y * view.ca;
		view.X = ( rx - view.left ) / view.span * view.W;
		view.Y = ( view.halfH - ry ) / ( 2 * view.halfH ) * view.H;

	}

	restart();

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		exclusive: true,
		label: 'Air flowing round a wing section, coloured by pressure, with markers carried along by the flow',
		params: { angle: flow.angle },
		onParam( f, key, value ) {

			if ( key === 'angle' ) flow.angle = value; // the wind far away turns at once and the flow near the wing follows

		},
		pointer( f, type, x, y ) {

			if ( type !== 'down' ) return;
			// back from the figure to the wing's coordinates
			const rx = view.left + x / view.W * view.span - 0.25, ry = view.halfH - y / view.H * 2 * view.halfH;
			if ( release( ROWS * RAKE + nextFree, 0.25 + rx * view.ca + ry * view.sa, - rx * view.sa + ry * view.ca, 0 ) ) nextFree = ( nextFree + 1 ) % FREE;

		},
		update( f, dt ) {

			const before = flow.time;
			flow.advance( dt * 0.6, 10 );
			move( flow.time - before );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			view.W = W;
			view.H = H;
			view.halfH = view.span / 2 * H / W;
			view.left = 0.62 - view.span / 2;
			view.ca = Math.cos( - flow.angle );
			view.sa = Math.sin( - flow.angle );
			camera.left = view.left;
			camera.right = view.left + view.span;
			camera.top = view.halfH;
			camera.bottom = - view.halfH;
			camera.updateProjectionMatrix();
			group.rotation.z = - flow.angle;

			const p = flow.field( 'pressure' ), a = pressure.array;
			for ( let k = 0; k < N; k ++ ) a[ k ] = p[ k ];
			pressure.needsUpdate = true;
			f.renderScene( scene, camera );

			const fine = clamp( W / 700, 0.6, 1 );
			ctx.lineWidth = 1.3 * fine;
			ctx.strokeStyle = P.ink;
			ctx.fillStyle = P.ink;
			for ( let m = 0; m < COUNT; m ++ ) {

				if ( age[ m ] < 0 || age[ m ] >= LIFE ) continue;
				const alpha = smoothstep( 0, 0.15, age[ m ] ) * ( 1 - smoothstep( LIFE - 0.5, LIFE, age[ m ] ) ), n = length[ m ];
				if ( n > 1 ) {

					ctx.beginPath();
					for ( let k = 0; k < n; k ++ ) {

						const at = ( m * KEEP + ( head[ m ] - ( n - 1 - k ) + KEEP * 2 ) % KEEP ) * 2;
						toScreen( trail[ at ], trail[ at + 1 ] );
						k === 0 ? ctx.moveTo( view.X, view.Y ) : ctx.lineTo( view.X, view.Y );

					}

					toScreen( mx[ m ], my[ m ] );
					ctx.lineTo( view.X, view.Y );
					ctx.globalAlpha = 0.42 * alpha;
					ctx.stroke();

				}

				toScreen( mx[ m ], my[ m ] );
				ctx.globalAlpha = alpha;
				ctx.beginPath();
				ctx.arc( view.X, view.Y, 2.3 * fine, 0, Math.PI * 2 );
				ctx.fill();

			}

			ctx.globalAlpha = 1;
			ctx.beginPath();
			for ( let i = 0; i < wing.length; i += 2 ) {

				toScreen( wing[ i ], wing[ i + 1 ] );
				i === 0 ? ctx.moveTo( view.X, view.Y ) : ctx.lineTo( view.X, view.Y );

			}

			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.6;
			ctx.stroke();
			feather( ctx, W, H, { left: W * 0.07, right: W * 0.07, top: W * 0.07, bottom: W * 0.07 } );

		}
	} );
	fig.slider( angleEl, 'angle', { label: 'Angle of attack', map: ( t ) => t * 10 * Math.PI / 180, unmap: ( a ) => a / ( 10 * Math.PI / 180 ), format: ( t ) => `${ ( t * 10 ).toFixed( 1 ) } degrees`, color: P.c0 } );
	return fig;

}

/**
 * The flow past a plate held square to the wind, coloured by speed, with an arrow for the
 * velocity at every point of a lattice.
 */
function plateFigure( container, viscosityEl ) {

	const P = palette(), stage = getStage();
	const fluid = new FluidGrid( {
		renderer: stage.renderer,
		nx: 384, ny: 128,
		boundaryX: 'channel', boundaryY: 'slip',
		viscosity: 1e-2, maxSpeed: 2.5, pressureIterations: 8, // made with the largest viscosity the slider reaches, so the step is safe for all of them
		glsl: {
			solid: 'float solid( vec2 p ) { return abs( p.x - 0.78 ) < 0.035 && abs( p.y - 0.5 ) < 0.095 ? 1.0 : 0.0; }',
			init: 'vec4 init( vec2 p ) { return vec4( 1.0, 0.0, 0.0, 0.0 ); }',
			// a breath of unevenness in the wind, without which a perfectly even wake would never start to swing
			inflow: 'vec2 inflow( float y, float t ) { return vec2( 1.0, 0.02 * sin( 1.3 * t ) ); }'
		}
	} );
	const viscosity = ( t ) => logLerp( 1.5e-4, 1e-2, t );
	fluid.viscosity = viscosity( 0.3 );

	const scene = new Scene();
	const plane = new Mesh( new PlaneGeometry( fluid.width, fluid.height ), fluid.displayMaterial( { mode: 'speed', range: 2.1 } ) );
	plane.position.set( fluid.width / 2, fluid.height / 2, 0 );
	scene.add( plane );

	const NX = 45, arrows = fluidArrows( fluid, { columns: NX, rows: NX / 3, limit: 1.6 } ); // the finest lattice; a narrow figure draws fewer arrows
	scene.add( arrows );
	const camera = new OrthographicCamera( 0, fluid.width, fluid.height, 0, - 1, 1 );
	const bar = { low: 'slow', high: 'fast' }, unable = { color: P.c5 };

	const fig = new Figure( container, {
		aspect: 2.6,
		animated: true,
		resettable: true,
		exclusive: true,
		label: 'Air flowing past a plate held square to the wind, coloured by speed, with arrows showing its velocity',
		params: { viscosity: 0.3 },
		onParam( f, key, value ) {

			if ( key === 'viscosity' ) fluid.viscosity = viscosity( value );

		},
		update( f, dt ) {

			fluid.advance( dt, 0.55 );

		},
		reset() {

			fluid.reset();

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			if ( ! fluid.supported ) {

				label( ctx, 'This device cannot run the simulation.', W / 2, H / 2, unable );
				return;

			}

			// the field keeps its own proportions, three to one, above a strip for the scale of colours
			const fw = W, fh = W / 3, k = fw / fluid.width;
			const nx = W < 420 ? 27 : W < 560 ? 36 : NX;
			arrows.layout( nx, nx / 3 );
			arrows.sync( fw / nx * 0.62, f.pixelRatio, 1.4 );
			f.renderScene( scene, camera, 0, 0, fw, fh );
			ctx.fillStyle = '#8D8D8D';
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.rect( ( 0.78 - 0.035 ) * k, fh - ( 0.5 + 0.095 ) * k, 0.07 * k, 0.19 * k );
			ctx.fill();
			ctx.stroke();
			feather( ctx, fw, fh, { left: W * 0.035, right: W * 0.035, top: W * 0.035, bottom: W * 0.035 } );

			const bw = Math.min( 240, W * 0.42 ), bh = 9;
			colorBar( ctx, ROCKET, ( W - bw ) / 2, fh + ( H - fh - bh ) / 2, bw, bh, bar );

		}
	} );
	fig.slider( viscosityEl, 'viscosity', { label: 'Viscosity', format: ( t ) => t < 0.34 ? 'thin' : t < 0.67 ? 'thicker' : 'thick', color: P.ink } );
	return fig;

}

/** The field of grass seen in perspective from any side, with leaves blowing over it. */
function grassFigure( container, timeEl ) {

	const P = palette();
	const grass = createGrass(), leaves = createLeaves( 30, { bx: 1.8, by: 1.8, seed: 3, color: P.c1 } ); // the leaves come and go beyond the field, where the figure fades
	const scene = new Scene(), root = new Group();
	root.add( grass.group, leaves.mesh );
	scene.add( root );
	const camera = new PerspectiveCamera( 19.5, 1, 1, 40 );
	camera.position.set( 0, 0, 9.4 );
	const control = new Orbit( { yaw: 0.55, pitch: - 1.02, pitchLimits: [ - 1.47, 0 ], up: 'z' } );
	const sky = { key: 0, gradient: null };

	const fig = new Figure( container, {
		aspect: 1.25,
		animated: true,
		control,
		fixedStep: 1 / 60,
		label: 'A field of grass bending in a gusty wind, with leaves carried over it; drag to look from another side',
		params: { speed: 0.5 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 0, WIND_TURN );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			if ( sky.key !== H ) {

				sky.key = H;
				sky.gradient = ctx.createLinearGradient( 0, 0, 0, H );
				sky.gradient.addColorStop( 0, '#C9D6E6' );
				sky.gradient.addColorStop( 0.55, '#E4EAF1' );
				sky.gradient.addColorStop( 1, P.paper );

			}

			ctx.fillStyle = sky.gradient;
			ctx.fillRect( 0, 0, W, H );
			camera.aspect = W / H;
			camera.fov = W / H < 1.1 ? 19.5 * 1.1 * H / W : 19.5; // keep the whole field in a narrow figure
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			root.position.set( 0, - 0.22, 0 );
			grass.uniforms.uTime.value = f.state.t;
			f.renderScene( scene, camera );
			feather( ctx, W, H, { left: Math.min( W, H ) * 0.09, right: Math.min( W, H ) * 0.09, top: Math.min( W, H ) * 0.09, bottom: Math.min( W, H ) * 0.09 } );

		}
	} );
	timeSlider( fig, timeEl );
	return fig;

}

/**
 * The grass seen from straight above beside a drawing of the same wind.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl
 * @param {string} kind - What the right half shows: 'arrows', 'cells', 'paths' or 'speed'.
 * @param {string} description - For screen readers.
 * @return {Figure}
 */
function fieldFigure( container, timeEl, kind, description ) {

	const P = palette();
	const HALF = 1.3; // the view reaches a little past the field, whose blades lean out over its edge
	const grass = createGrass(), leaves = createLeaves( kind === 'paths' ? 9 : 6, { seed: kind.length * 7 + 2, color: P.c1 } );
	const scene = new Scene();
	scene.add( grass.group, leaves.mesh );
	const camera = new OrthographicCamera( - HALF, HALF, HALF, - HALF, 0.1, 10 );
	camera.position.set( 0, 0, 5 );

	let mapScene = null, mapUniforms = null;
	if ( kind === 'speed' ) {

		mapUniforms = { uTime: { value: 0 }, uKind: { value: 0 }, uTurn: { value: WIND_TURN } };
		mapScene = new Scene();
		mapScene.add( new Mesh( new PlaneGeometry( 2, 2 ), new ShaderMaterial( {
			uniforms: mapUniforms,
			vertexShader: 'varying vec2 vPlace; void main() { vPlace = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
			fragmentShader: /* glsl */`
				uniform float uTime;
				varying vec2 vPlace;
				${ WIND_GLSL }
				${ glslColormap( 'speedColor', ROCKET ) }
				void main() {
					vec2 e = smoothstep( 1.0, 0.9, abs( vPlace ) );
					gl_FragColor = vec4( speedColor( length( wind( vPlace, uTime ) ) ), e.x * e.y );
					#include <colorspace_fragment>
					gl_FragColor.rgb *= gl_FragColor.a;
				}`,
			transparent: true, premultipliedAlpha: true, depthTest: false
		} ) ) );

	}

	const bar = { low: 'slow', high: 'fast' }, divider = withAlpha( P.ink, 0.28 ), cellColor = withAlpha( P.c4, 0.75 ), arrowColor = kind === 'paths' ? withAlpha( P.c2, 0.3 ) : P.c2;
	const panel = { x: 0, y: 0, w: 1, h: 1, bx: 1, by: 1 };
	const LATTICE = kind === 'cells' ? 14 : 20;

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		fixedStep: 1 / 60,
		label: description,
		params: { speed: 0.5 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 0, WIND_TURN );

		},
		draw( f, ctx ) {

			// the squares sit at the top, small enough for the field's corner to clear the button below it
			const W = f.width, H = f.height, s = Math.min( H * 0.95, W / 2, ( H - 46 ) * HALF / ( HALF + 1 ) * 2 ), t = f.state.t;
			const lx = W / 4 - s / 2, rx = W * 3 / 4 - s / 2, top = 0;
			grass.uniforms.uTime.value = t;
			f.renderScene( scene, camera, lx, top, s, s );
			feather( ctx, s, s, { x: lx, y: top, left: s * 0.07, right: s * 0.07, top: s * 0.07, bottom: s * 0.07 } );

			ctx.fillStyle = divider;
			ctx.fillRect( W / 2 - 0.5, s * 0.08, 1, s * 0.84 );

			// the field's own square inside the right half, on the same scale as the grass
			panel.w = panel.h = s / HALF;
			panel.x = rx + ( s - panel.w ) / 2;
			panel.y = top + ( s - panel.h ) / 2;
			const fine = s / 350;
			if ( kind === 'speed' ) {

				mapUniforms.uTime.value = t;
				f.renderScene( mapScene, camera, rx, top, s, s );
				const bw = panel.w * 0.7, bh = Math.max( 6, 9 * fine );
				colorBar( ctx, ROCKET, panel.x + ( panel.w - bw ) / 2, panel.y + panel.h + ( top + s - panel.y - panel.h - bh ) / 2, bw, bh, bar );
				return;

			}

			if ( kind === 'cells' ) drawCells( ctx, panel, LATTICE, LATTICE, cellColor );
			drawWind( ctx, panel, LATTICE, LATTICE, t, 0, WIND_TURN, arrowColor, Math.max( 1.1, 1.7 * fine ), kind === 'cells' ? 0.74 : 1.2 );
			if ( kind === 'paths' ) drawLeafTrails( ctx, panel, leaves, P.c1, Math.max( 2.2, 3 * fine ) );

		}
	} );
	timeSlider( fig, timeEl );
	return fig;

}

/** A steady wind over a wide field, as arrows that stand still and markers that move through them. */
function steadyFigure( container, timeEl, turnEl ) {

	const P = palette();
	const leaves = createLeaves( 16, { bx: 2, by: 1, seed: 11 } );
	const panel = { x: 0, y: 0, w: 1, h: 1, bx: 2, by: 1 }, arrowColor = withAlpha( P.c2, 0.6 );
	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		fixedStep: 1 / 60,
		label: 'A steady wind drawn as arrows, with markers that follow it; a slider turns the wind round',
		params: { speed: 0.5, turn: 0 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 1, f.params.turn );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			panel.w = W;
			panel.h = H;
			drawWind( ctx, panel, 32, 16, f.state.t, 1, f.params.turn, arrowColor, Math.max( 1.1, 1.6 * W / 700 ), 0.9 );
			drawLeafTrails( ctx, panel, leaves, P.c1, Math.max( 2.2, 3 * W / 700 ) );
			feather( ctx, W, H, { left: W * 0.05, right: W * 0.05, top: W * 0.05, bottom: W * 0.05 } );

		}
	} );
	timeSlider( fig, timeEl );
	fig.slider( turnEl, 'turn', { label: 'Direction of the wind', map: ( t ) => ( t - 0.5 ) * Math.PI, unmap: ( a ) => a / Math.PI + 0.5, format: ( t ) => `${ Math.round( ( t - 0.5 ) * 180 ) } degrees`, color: P.c2 } );
	return fig;

}

export const figures = [
	{
		id: 'flow-wing',
		title: 'The air round a wing',
		text: 'Air streams from the left past the section of a <span class="naz-c0">wing</span>, where the colour shows pressure, <span class="naz-c5">red</span> where the air is squeezed and <span class="naz-c3">blue</span> where it is thinned, and the dark markers are set free in rows upstream so that you can watch each one being steered round the wing, drop one of your own with a click, and change the angle at which the wing meets the air with the slider.',
		controls: [ 'slider' ],
		build: wingFigure
	},
	{
		id: 'flow-plate',
		title: 'The air behind a plate',
		text: 'A flat plate held square to the same stream leaves a restless wake behind it, drawn here with a colour for how fast the air moves at each place and a small arrow for which way it goes, and the slider makes the air thinner or thicker, which decides whether the wake swings from side to side or settles into two quiet eddies.',
		controls: [ 'slider' ],
		build: plateFigure
	},
	{
		id: 'flow-grass',
		title: 'Wind in the grass',
		text: 'Air cannot be seen, so the way to understand these pictures is to begin with something that shows it, and a field of grass does this well, because every blade bends the way the wind over it blows and bends further the harder it blows, while the <span class="naz-c1">leaves</span> drifting above are carried wherever the air takes them, and you can drag the field to look at it from another side and slow time down with the slider.',
		controls: [ 'slider' ],
		build: grassFigure
	},
	{
		id: 'flow-arrows',
		title: 'An arrow for every place',
		text: 'Seen from straight above, each blade becomes a pointer that tells which way the wind blows over it and, by how far it is laid over, how fast, and the right half draws exactly that as a lattice of arrows, each <span class="naz-c2">arrow</span> pointing along the wind at its place and growing longer where the wind is faster, which is called the velocity of the air there.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'arrows', 'Grass seen from above beside a lattice of arrows showing the direction and speed of the wind' )
	},
	{
		id: 'flow-samples',
		title: 'What one arrow stands for',
		text: 'The wind has a velocity at every single point and no drawing could hold them all, so each arrow speaks for the air inside its own <span class="naz-c4">small square</span> of the field, and a finer lattice of smaller squares would describe the same wind in more detail.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'cells', 'Grass seen from above beside arrows, each inside the small square of the field it describes' )
	},
	{
		id: 'flow-paths',
		title: 'Following the air',
		text: 'The arrows say what the air does at a fixed place, and to see instead where the air goes each <span class="naz-c1">leaf</span> is drawn on the right as a marker that leaves a line behind it, and because the wind keeps changing a marker does not simply follow the arrows as they stand at any one moment.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'paths', 'Grass and leaves seen from above beside markers that trace the paths of the leaves over faint arrows' )
	},
	{
		id: 'flow-speed',
		title: 'Speed as colour',
		text: 'When only the speed of the wind matters it can be painted as a colour at every point, dark where the air is nearly still and bright where it is fast, which shows the gusts crossing the field far more finely than a lattice of arrows could.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'speed', 'Grass seen from above beside a map of the wind speed in colour' )
	},
	{
		id: 'flow-steady',
		title: 'A steady wind',
		text: 'In this wider field the wind is steady, so the <span class="naz-c2">arrows</span> never change even though the air keeps streaming through them, and each <span class="naz-c1">marker</span> now follows the arrows exactly and takes the same path as the one before it, and the second slider turns the whole wind round.',
		controls: [ 'slider', 'slider' ],
		build: steadyFigure
	}
];
