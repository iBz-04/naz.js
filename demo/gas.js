// Gas in a box: 3D hard spheres, collisions flash, a movable wall, and the pressure it feels.
import { Scene, PerspectiveCamera, Vector3, Group } from 'naz.js';
import { Figure, ArcBall, palette, line, polyline, label, labelSize, project, withAlpha } from 'naz.js/explain';
import { ParticleGas, createParticlePoints } from 'naz.js/explain/sim';

export function gasFigure( container, widthEl ) {

	const P = palette();
	const N = 1500;
	const gas = new ParticleGas( { count: N, dimensions: 3, radius: 0.018, speed: 1 } );
	const points = createParticlePoints( N, { radius: 0.018, color: P.c3, highlightColor: P.c1 } );
	const highlight = new Float32Array( N );

	const scene = new Scene();
	const group = new Group();
	group.add( points );
	scene.add( group );
	const camera = new PerspectiveCamera( 30, 1, 0.1, 50 );
	camera.position.set( 0, 0, 7.5 );
	const control = new ArcBall();
	control.quaternion.setFromAxisAngle( new Vector3( 1, 0.6, 0 ).normalize(), 0.45 );

	const HISTORY = 120;
	const history = new Float32Array( HISTORY );
	let head = 0, pressure = 0, clock = 0;
	const corner = new Vector3();

	const fig = new Figure( container, {
		aspect: 1.25,
		animated: true,
		exclusive: true,
		control,
		label: 'Molecules of a gas bouncing inside a box with a movable wall; a graph shows the pressure on the walls',
		params: { width: 0.5 },
		step( f, h ) {

			const target = 0.5 + 1.5 * f.params.width; // right wall position
			const cur = gas.max[ 0 ];
			const next = cur + Math.max( - 0.6 * h, Math.min( 0.6 * h, target - cur ) ); // the piston moves at a finite speed
			if ( next !== cur ) gas.moveWall( 0, 1, next, h );
			gas.resetImpulses();
			gas.step( h );

			// pressure = impulse per area per time, smoothed
			let area = 0;
			const ex = gas.max[ 0 ] - gas.min[ 0 ], ey = 2, ez = 2;
			area = 2 * ( ey * ez + ex * ez + ex * ey );
			const p = gas.wallImpulse.reduce( ( s, v ) => s + v, 0 ) / ( area * h );
			pressure += ( p - pressure ) * ( 1 - Math.exp( - h / 0.25 ) );
			clock += h;
			if ( clock >= 1 / 30 ) {

				clock -= 1 / 30;
				history[ head ] = pressure;
				head = ( head + 1 ) % HISTORY;

			}

		},
		fixedStep: 1 / 240,
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			const boxH = H * 0.8;
			camera.aspect = W / boxH;
			camera.updateProjectionMatrix();
			group.quaternion.copy( control.quaternion );
			group.updateMatrixWorld();

			for ( let i = 0; i < N; i ++ ) highlight[ i ] = Math.max( 0, 1 - gas.lastHit[ i ] / 0.15 );
			points.update( gas.position, highlight );
			f.renderScene( scene, camera, 0, 0, W, boxH );

			// box edges, projected
			const lo = gas.min, hi = gas.max;
			const c = [];
			for ( let k = 0; k < 8; k ++ ) {

				corner.set( k & 1 ? hi[ 0 ] : lo[ 0 ], k & 2 ? hi[ 1 ] : lo[ 1 ], k & 4 ? hi[ 2 ] : lo[ 2 ] ).applyQuaternion( group.quaternion );
				c.push( project( corner, camera, W, boxH ) );

			}

			for ( const [ a, b ] of [[ 0, 1 ], [ 2, 3 ], [ 4, 5 ], [ 6, 7 ], [ 0, 2 ], [ 1, 3 ], [ 4, 6 ], [ 5, 7 ], [ 0, 4 ], [ 1, 5 ], [ 2, 6 ], [ 3, 7 ]] ) {

				const piston = ( a & 1 ) && ( b & 1 );
				line( ctx, c[ a ].x, c[ a ].y, c[ b ].x, c[ b ].y, piston ? P.c1 : withAlpha( P.ink, 0.6 ), piston ? 2.5 : 1.25, piston ? null : [ 4, 4 ] );

			}

			// pressure graph
			const top = boxH + 6, gh = H - top - 8, left = 0.1 * W, right = 0.9 * W;
			line( ctx, left, top + gh, right, top + gh, withAlpha( P.ink, 0.3 ), 1 );
			let pmax = 0;
			for ( let i = 0; i < HISTORY; i ++ ) pmax = Math.max( pmax, history[ i ] );
			const scale = Math.max( pmax * 1.2, 1e-3 );
			const pts = [];
			for ( let i = 0; i < HISTORY; i ++ ) pts.push( left + ( right - left ) * i / ( HISTORY - 1 ), top + gh - history[ ( head + i ) % HISTORY ] / scale * gh );
			polyline( ctx, pts, P.c3, 2 );
			label( ctx, 'pressure', left, top + 4, { align: 'left', size: labelSize( 16 ), color: P.c3 } );

		}
	} );

	fig.slider( widthEl, 'width', { label: 'Box width', color: P.c1 } );
	return fig;

}
