// Airfoil: viscous flow round a wing on a wing-fitted grid, with streak markers, a live lift
// coefficient, and the angle of attack on a slider.
import { Scene, OrthographicCamera, BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, Group, Color, DoubleSide } from 'naz.js';
import { Figure, palette, label, labelSize, withAlpha } from 'naz.js/explain';
import { AirfoilFlow } from 'naz.js/explain/sim';

export function airfoilFigure( container, angleEl, viewEl ) {

	const P = palette();
	const flow = new AirfoilFlow( { reynolds: 1000, angle: 6 * Math.PI / 180, radial: 72, around: 128 } );
	const N = flow.ns * flow.nt;

	const geometry = new BufferGeometry();
	const pos = new Float32Array( N * 3 );
	for ( let k = 0; k < N; k ++ ) pos.set( [ flow.x[ k ], flow.y[ k ], 0 ], k * 3 );
	geometry.setAttribute( 'position', new BufferAttribute( pos, 3 ) );
	const colors = new BufferAttribute( new Float32Array( N * 3 ), 3 );
	geometry.setAttribute( 'color', colors );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );

	const scene = new Scene();
	const group = new Group(); // turned by −α so the free stream reads from left to right
	group.add( new Mesh( geometry, new MeshBasicMaterial( { vertexColors: true, side: DoubleSide } ) ) ); // the grid's winding runs clockwise on screen
	scene.add( group );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );

	const high = new Color( '#d8462a' ), low = new Color( '#2f73b8' ), zero = new Color( '#ffffff' );
	const slow = new Color( '#1d2a4a' ), fast = new Color( '#f2ead2' ), tmp = new Color();
	const views = [ 'pressure', 'speed', 'vorticity' ];

	// streak markers released from a rake upstream
	const RAKE = 17, LIFE = 3.2, TRAIL = 90;
	const markers = [];
	const spawn = ( m ) => {

		const y = - 0.45 + 0.9 * ( m.slot / ( RAKE - 1 ) );
		const ca = Math.cos( flow.angle ), sa = Math.sin( flow.angle );
		// the rake is upstream along the free stream, which arrives at angle α to the wing
		const g = flow.locate( 0.25 - 0.9 * ca - y * sa, - 0.9 * sa + y * ca );
		if ( g ) Object.assign( m, g, { age: 0, trail: [] } );

	};

	for ( let k = 0; k < RAKE * 3; k ++ ) {

		const m = { slot: k % RAKE, s: 0, t: 0, age: 0, trail: [] };
		spawn( m );
		m.age = - Math.floor( k / RAKE ) * LIFE / 3; // stagger so the rake releases in waves
		markers.push( m );

	}

	const vel = [ 0, 0 ];
	function moveMarkers( dt ) {

		for ( const m of markers ) {

			m.age += dt;
			if ( m.age < 0 ) continue;
			// midpoint step in grid coordinates
			flow.gridVelocity( m.s, m.t, vel );
			const s1 = m.s + 0.5 * dt * vel[ 0 ], t1 = m.t + 0.5 * dt * vel[ 1 ];
			flow.gridVelocity( s1, t1, vel );
			m.s += dt * vel[ 0 ];
			m.t += dt * vel[ 1 ];
			const p = flow.position( m.s, m.t );
			m.trail.push( p.x, p.y );
			if ( m.trail.length > TRAIL * 2 ) m.trail.splice( 0, 2 );
			if ( m.age > LIFE || m.s > flow.smax * 0.97 || p.x > 2.6 ) spawn( m );

		}

	}

	const fig = new Figure( container, {
		aspect: 2.2,
		animated: true,
		resettable: true,
		exclusive: true,
		label: 'Air flowing over a wing, coloured by pressure, with streak lines and the lift coefficient',
		params: { angle: 6 / 24, view: 0 },
		onParam( f, key, value ) {

			if ( key === 'angle' ) {

				flow.reset( value * 24 * Math.PI / 180 );
				for ( const m of markers ) spawn( m );

			}

		},
		update( f, dt ) {

			const before = flow.time;
			flow.advance( dt * 0.6, 10 );
			moveMarkers( flow.time - before );

		},
		reset() {

			flow.reset();
			for ( const m of markers ) spawn( m );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, span = 2.8, cx = 0.75;
			const halfH = span / 2 * H / W;
			camera.left = cx - span / 2;
			camera.right = cx + span / 2;
			camera.top = halfH;
			camera.bottom = - halfH;
			camera.updateProjectionMatrix();
			group.position.set( 0.25, 0, 0 );
			group.rotation.z = - flow.angle;
			group.children[ 0 ].position.set( - 0.25, 0, 0 );

			const view = views[ f.params.view ];
			const values = flow.field( view );
			const c = colors.array;
			for ( let k = 0; k < N; k ++ ) {

				const v = values[ k ];
				if ( view === 'speed' ) tmp.copy( slow ).lerp( fast, Math.min( 1, v / 1.6 ) );
				else {

					const t = Math.max( - 1, Math.min( 1, v * ( view === 'pressure' ? 2.2 : 0.06 ) ) );
					tmp.copy( zero ).lerp( t > 0 ? high : low, Math.abs( t ) ** 0.8 );

				}

				c[ 3 * k ] = tmp.r;
				c[ 3 * k + 1 ] = tmp.g;
				c[ 3 * k + 2 ] = tmp.b;

			}

			colors.needsUpdate = true;
			f.renderScene( scene, camera );

			// physical (x, y) to screen, through the same rotation
			const ca = Math.cos( - flow.angle ), sa = Math.sin( - flow.angle );
			const sx = ( x, y ) => {

				const rx = 0.25 + ( x - 0.25 ) * ca - y * sa, ry = ( x - 0.25 ) * sa + y * ca;
				return [ ( rx - camera.left ) / span * W, ( halfH - ry ) / ( 2 * halfH ) * H ];

			};

			ctx.lineWidth = 1.2;
			for ( const m of markers ) {

				if ( m.trail.length < 4 ) continue;
				ctx.beginPath();
				for ( let i = 0; i < m.trail.length; i += 2 ) {

					const [ X, Y ] = sx( m.trail[ i ], m.trail[ i + 1 ] );
					i === 0 ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

				}

				ctx.strokeStyle = withAlpha( view === 'speed' ? '#ffffff' : P.ink, 0.55 * Math.min( 1, m.age * 3 ) );
				ctx.stroke();

			}

			// the wing itself
			const wing = flow.surface();
			ctx.beginPath();
			for ( let i = 0; i < wing.length; i += 2 ) {

				const [ X, Y ] = sx( wing[ i ], wing[ i + 1 ] );
				i === 0 ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

			}

			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.5;
			ctx.stroke();

			const F = flow.forces();
			const deg = Math.round( flow.angle * 180 / Math.PI );
			label( ctx, `angle of attack ${ deg }°   lift coefficient ${ F.cl.toFixed( 2 ) }`, 14, 20, { align: 'left', size: labelSize( 16 ), color: view === 'speed' ? '#fff' : P.text, haloColor: view === 'speed' ? 'rgba(0,0,0,0.4)' : P.paper } );

		}
	} );

	fig.slider( angleEl, 'angle', { label: 'Angle of attack', format: ( t ) => `${ Math.round( t * 24 ) } degrees`, color: P.ink } );
	fig.segmented( viewEl, 'view', [ 'Pressure', 'Speed', 'Vorticity' ] );
	return fig;

}
