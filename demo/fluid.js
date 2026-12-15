// Wind tunnel: GPU Navier–Stokes past a flat plate, streak markers, three field views, drag to stir.
import { Scene, OrthographicCamera, PlaneGeometry, Mesh } from 'naz.js';
import { Figure, getStage, palette, label, labelSize, logLerp } from 'naz.js/explain';
import { FluidGrid, FlowMarkers } from 'naz.js/explain/sim';

export function fluidFigure( container, viscEl, modeEl ) {

	const P = palette();
	const stage = getStage();
	const fluid = new FluidGrid( {
		renderer: stage.renderer,
		nx: 384, ny: 128,
		boundaryX: 'channel', boundaryY: 'slip',
		viscosity: 2e-4, maxSpeed: 2.5, pressureIterations: 8,
		glsl: {
			uniforms: 'uniform float uAngle;',
			// a thin plate pivoting about its centre
			solid: /* glsl */`float solid( vec2 p ) {
				vec2 d = p - vec2( 0.6, 0.5 );
				float c = cos( uAngle ), s = sin( uAngle );
				vec2 q = vec2( c * d.x + s * d.y, - s * d.x + c * d.y );
				return abs( q.x ) < 0.12 && abs( q.y ) < 0.012 ? 1.0 : 0.0;
			}`,
			init: 'vec4 init( vec2 p ) { return vec4( 1.0, 0.0, 0.0, 0.0 ); }',
			inflow: 'vec2 inflow( float y, float t ) { return vec2( 1.0, 0.0 ); }'
		},
		uniforms: { uAngle: { value: 0.35 } }
	} );

	const markers = new FlowMarkers( fluid, {
		sources: Array.from( { length: 11 }, ( _, k ) => [ 0.02, ( k + 0.5 ) / 11 ] ),
		perSource: 54, history: 40, sampleInterval: 0.025, releaseInterval: 0.06
	} );

	const scene = new Scene();
	const material = fluid.displayMaterial( { mode: 'speed', range: 1.6 } );
	const plane = new Mesh( new PlaneGeometry( fluid.width, fluid.height ), material );
	plane.position.set( fluid.width / 2, fluid.height / 2, 0 );
	scene.add( plane );
	const ribbons = markers.createMesh( { width: 1.25, color: 0xffffff, opacity: 0.7, pixelRatio: stage.pixelRatio } );
	scene.add( ribbons );
	const camera = new OrthographicCamera( 0, fluid.width, fluid.height, 0, - 1, 1 );

	const modes = [ 'speed', 'vorticity', 'pressure' ];
	const ranges = { speed: 1.6, vorticity: 40, pressure: 0.6 };
	let last = null;

	const toSim = ( f, x, y ) => [ x / f.width * fluid.width, ( 1 - y / f.height ) * fluid.height ];

	const fig = new Figure( container, {
		aspect: 3,
		animated: true,
		resettable: true,
		exclusive: true,
		label: 'Air flowing past a tilted plate; drag in the flow to stir it',
		params: { visc: 0.4, mode: 0 },
		onParam( f, key, value ) {

			if ( key === 'visc' ) fluid.viscosity = logLerp( 2e-5, 2e-3, value );
			if ( key === 'mode' ) {

				material.setMode( modes[ value ] );
				material.uniforms.uRange.value = ranges[ modes[ value ] ];
				const c = ribbons.material.uniforms.uColor.value, v = value === 0 ? 1 : 0.007; // white on the dark speed map, near-black elsewhere (linear)
				c.set( v, v, v, c.w );

			}

		},
		update( f, dt ) {

			fluid.advance( dt, 0.5, ( h ) => markers.step( h ) );

		},
		reset() {

			fluid.reset();
			markers.reset();

		},
		pointer( f, type, x, y ) {

			const [ sx, sy ] = toSim( f, x, y );
			if ( type === 'down' ) last = { x: sx, y: sy, t: performance.now() };
			else if ( type === 'move' && last ) {

				const now = performance.now(), dt = Math.max( ( now - last.t ) / 1000, 1 / 240 );
				fluid.splat( sx, sy, ( sx - last.x ) / dt * 0.5, ( sy - last.y ) / dt * 0.5, 0.04 );
				last = { x: sx, y: sy, t: now };

			} else if ( type === 'up' ) {

				fluid.clearSplat();
				last = null;

			}

		},
		draw( f, ctx ) {

			if ( ! fluid.supported ) {

				label( ctx, 'This device cannot run the GPU fluid simulation.', f.width / 2, f.height / 2, { color: P.c5 } );
				return;

			}

			material.uniforms.uPixelScale.value = 1;
			f.renderScene( scene, camera );

			// the plate, drawn crisply on top
			const a = fluid.uniforms.uAngle.value;
			const cx = 0.6 / fluid.width * f.width, cy = ( 1 - 0.5 / fluid.height ) * f.height;
			const sx = f.width / fluid.width;
			ctx.save();
			ctx.translate( cx, cy );
			ctx.rotate( - a );
			ctx.fillStyle = P.c0;
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.roundRect( - 0.12 * sx, - 0.012 * sx, 0.24 * sx, 0.024 * sx, 2 );
			ctx.fill();
			ctx.stroke();
			ctx.restore();

			label( ctx, [ 'speed', 'vorticity', 'pressure' ][ f.params.mode ], 12, 18, { align: 'left', size: labelSize( 16 ), color: '#fff', haloColor: 'rgba(0,0,0,0.35)' } );

		}
	} );

	fig.slider( viscEl, 'visc', { label: 'Viscosity', color: P.ink } );
	fig.segmented( modeEl, 'mode', [ 'Speed', 'Vorticity', 'Pressure' ] );
	return fig;

}
