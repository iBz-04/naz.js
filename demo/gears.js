// A pair of machined involute spur gears on keyed shafts, with the line of action drawn over them.
import { Scene, OrthographicCamera, Group, Quaternion, Euler, Vector3 } from 'naz.js';
import { Figure, ArcBall, inkedMesh, palette, withAlpha, label, fadeWindow, smoothstep, labelSize, project, parts, PRESSURE_ANGLE as PRESSURE } from 'naz.js/explain';

export function gearsFigure( container, sliderEl ) {

	const P = palette();
	const N1 = 12, N2 = 20, m = 1, T = 3.2;
	const part = ( g, color ) => inkedMesh( g, { color, cap: 'none' } );

	const scene = new Scene();
	const root = new Group();
	scene.add( root );

	const geo1 = parts.spurGearGeometry( { teeth: N1, module: m, thickness: T } ), geo2 = parts.spurGearGeometry( { teeth: N2, module: m, thickness: T } );
	const g1 = geo1.userData.gear, g2 = geo2.userData.gear;
	const a = g1.rp + g2.rp, x1 = - a / 2 - ( g2.ra - g1.ra ) / 2, x2 = x1 + a;

	const wheels = [[ geo1, x1, P.c1 ], [ geo2, x2, P.c2 ]].map( ( [ geo, x, color ] ) => {

		const wheel = new Group();
		wheel.add( part( geo, color ), part( parts.keyedShaftGeometry( { radius: geo.userData.bore, length: T * 3.4, keyLength: T * 1.3 } ), '#D2D2D2' ) );
		wheel.position.x = x;
		root.add( wheel );
		return wheel;

	} );

	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 400 );
	camera.position.set( 0, 0, 200 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( - 0.42, 0.36, 0.04 ) ) } );
	const v = new Vector3(), front = T / 2 + 0.02;
	const at = ( f, x, y ) => project( root.localToWorld( v.set( x, y, front ) ), camera, f.width, f.height );

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		control,
		label: 'Two meshing involute gears on keyed shafts, with their line of action',
		params: { speed: 0.4, angle: 0 },
		update( f, dt ) {

			f.params.angle += dt * f.params.speed * 1.5;

		},
		draw( f, ctx ) {

			const half = g2.ra + 2.6, aspect = f.width / f.height;
			camera.left = - half * aspect;
			camera.right = half * aspect;
			camera.top = half;
			camera.bottom = - half;
			camera.updateProjectionMatrix();

			wheels[ 0 ].rotation.z = f.params.angle;
			wheels[ 1 ].rotation.z = Math.PI + Math.PI / N2 - f.params.angle * N1 / N2; // keeps the teeth in mesh
			root.quaternion.copy( control.quaternion );
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			// pitch circles, drawn on the gears' front faces
			ctx.setLineDash( [ 4, 5 ] );
			ctx.lineWidth = 1.2;
			ctx.strokeStyle = withAlpha( P.ink, 0.45 );
			for ( const [ x, r ] of [[ x1, g1.rp ], [ x2, g2.rp ]] ) {

				ctx.beginPath();
				for ( let i = 0; i <= 72; i ++ ) {

					const p = at( f, x + r * Math.cos( i / 72 * Math.PI * 2 ), r * Math.sin( i / 72 * Math.PI * 2 ) );
					i === 0 ? ctx.moveTo( p.x, p.y ) : ctx.lineTo( p.x, p.y );

				}

				ctx.stroke();

			}

			ctx.setLineDash( [] );

			// line of action: tangent to both base circles, through the pitch point
			const px = x1 + g1.rp, dx = Math.sin( PRESSURE ), dy = Math.cos( PRESSURE ), L = ( g1.rb + g2.rb ) * 0.36;
			const p0 = at( f, px - dx * L, - dy * L ), p1 = at( f, px + dx * L, dy * L ), pitch = at( f, px, 0 );
			ctx.strokeStyle = P.c5;
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.moveTo( p0.x, p0.y );
			ctx.lineTo( p1.x, p1.y );
			ctx.stroke();
			ctx.fillStyle = P.c5;
			ctx.beginPath();
			ctx.arc( pitch.x, pitch.y, 3.5, 0, Math.PI * 2 );
			ctx.fill();

			const s = labelSize( 18 );
			const below = ( x, r ) => at( f, x, - r * 1.02 );
			const b1 = below( x1, g1.ra ), b2 = below( x2, g2.ra );
			// captions belong to the face-on view: they fade as the gears are turned edge-on, and stay inside the figure
			const q = control.quaternion, facing = Math.abs( 1 - 2 * ( q.x * q.x + q.y * q.y ) ), shown = smoothstep( 0.6, 0.82, facing ), floor = f.height - s * 0.7;
			label( ctx, `${ N1 } teeth`, b1.x, Math.min( b1.y + s * 1.7, floor ), { color: P.c1, size: s, alpha: shown } );
			label( ctx, `${ N2 } teeth`, b2.x, Math.min( b2.y + s * 1.7, floor ), { color: P.c2, size: s, alpha: shown } );
			label( ctx, 'line of action', p1.x + 8, p1.y - 6, { color: P.c5, size: s * 0.85, align: 'left', alpha: fadeWindow( f.params.speed, - 1, 0.9, 0.2 ) } );

		}
	} );

	fig.slider( sliderEl, 'speed', { label: 'Rotation speed', value: 0.4 } );
	return fig;

}
