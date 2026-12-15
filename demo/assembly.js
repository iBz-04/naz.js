// A piston and connecting rod put together by a slider: rings, rod, wrist pin, circlips, then the cap and its bolts.
import { Scene, OrthographicCamera, Group, Quaternion, Euler, Vector3 } from 'naz.js';
import { Figure, ArcBall, inkedMesh, palette, parts, label, labelSize, smoothstep } from 'naz.js/explain';

const ROD = 142, BORE = 86;
const STEPS = [
	[ 0.00, 0.34, 'the rings spring open to pass over the crown' ],
	[ 0.34, 0.56, 'the rod comes up between the pin bosses' ],
	[ 0.56, 0.76, 'the wrist pin slides through piston and rod' ],
	[ 0.76, 0.88, 'circlips lock the pin in place' ],
	[ 0.88, 1.01, 'the cap is bolted round the crank pin' ]
];

export function assemblyFigure( container, sliderEl ) {

	const P = palette();
	const steel = '#D2D2D2', dark = '#6A6A6A';
	const part = ( g, color, o ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, o ) );

	const scene = new Scene();
	const root = new Group();
	scene.add( root );

	const pistonG = parts.pistonGeometry( { bore: BORE } );
	root.add( part( pistonG, P.c0 ) );

	const rings = pistonG.userData.rings.map( ( r, k ) => {

		const ring = part( parts.pistonRingGeometry( { bore: BORE, height: r.height - 0.15 } ), dark, { silhouettes: false } );
		ring.rotation.y = 1 + k * 2.1;
		root.add( ring );
		return { ring, seat: r.y };

	} );

	const rodG = parts.connectingRodGeometry( { length: ROD } );
	const rod = part( rodG.rod, P.c3 ), cap = part( rodG.cap, P.c3 ), bolts = part( rodG.bolts, dark );
	const pin = part( parts.wristPinGeometry( pistonG.userData.pin ), steel );
	const clips = [ 1, - 1 ].map( ( side ) => {

		const clip = part( parts.circlipGeometry(), '#4D4D4D', { silhouettes: false } );
		root.add( clip );
		return { clip, side };

	} );
	root.add( rod, cap, bolts, pin );

	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.28, - 0.62, 0 ) ) } );
	const centre = new Vector3(), seat = pistonG.userData.pin.half + 0.6;

	const fig = new Figure( container, {
		aspect: 1,
		control,
		label: 'A piston, its rings, wrist pin and connecting rod coming together as a slider is moved',
		params: { t: 0 },
		draw( f, ctx ) {

			const half = 192, aspect = f.width / f.height, t = f.params.t;
			camera.left = - half * aspect;
			camera.right = half * aspect;
			camera.top = half;
			camera.bottom = - half;
			camera.updateProjectionMatrix();

			// rings: lowest groove first, each stretched open until it is over its groove
			rings.forEach( ( r, k ) => {

				const a = smoothstep( k * 0.1, k * 0.1 + 0.14, t );
				const stretch = 1 + 0.055 * ( 1 - smoothstep( 0.82, 1, a ) );
				r.ring.position.y = r.seat + ( 1 - a ) * ( 78 - k * 16 );
				r.ring.scale.set( stretch, 1, stretch );

			} );

			// rod up from below, then the pin through it
			const up = smoothstep( 0.34, 0.56, t ), through = smoothstep( 0.56, 0.76, t );
			rod.position.y = - ROD - ( 1 - up ) * 62;
			pin.position.z = ( 1 - through ) * 92;

			// circlips: squeezed to enter the bore, then sprung into their grooves
			const lock = smoothstep( 0.76, 0.88, t );
			for ( const c of clips ) {

				const squeeze = 1 - 0.1 * Math.sin( Math.PI * Math.min( 1, lock * 1.25 ) );
				c.clip.position.z = c.side * ( seat + ( 1 - lock ) * 46 );
				c.clip.scale.set( squeeze, squeeze, 1 );

			}

			// cap and bolts close the big end
			const close = smoothstep( 0.88, 0.96, t ), tighten = smoothstep( 0.92, 1, t );
			cap.position.y = rod.position.y - ( 1 - close ) * 30;
			bolts.position.y = rod.position.y - ( 1 - tighten ) * 52;

			root.quaternion.copy( control.quaternion );
			root.position.set( 0, 0, 0 );
			root.updateMatrixWorld( true );
			root.position.copy( root.localToWorld( centre.set( 0, - 78, 14 ) ) ).negate();
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			// what is happening now, cross-fading between steps
			const size = labelSize( 18 );
			for ( const [ from, to, text ] of STEPS ) {

				const fade = Math.min( smoothstep( from - 0.02, from + 0.03, t ), 1 - smoothstep( to - 0.03, to + 0.02, t ) );
				label( ctx, text, f.width / 2, f.height - size * 1.1, { color: P.text, size, alpha: fade } );

			}

		}
	} );

	fig.slider( sliderEl, 't', { label: 'Assembly', value: 0, color: P.c0, format: ( t ) => `${ Math.round( t * 100 ) } percent assembled` } );
	return fig;

}
