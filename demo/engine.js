// Crank-slider mechanism in 3D: shaded parts, ink outlines, a hatched cutaway, arcball and projected labels.
import { Scene, OrthographicCamera, PerspectiveCamera, CylinderGeometry, BoxGeometry, Group, Plane, Vector3, Quaternion, Euler, Mesh } from 'naz.js';
import { Figure, ArcBall, inkedMesh, palette, label, project, fadeWindow, labelSize, line } from 'naz.js/explain';

export function engineFigure( container, angleEl, cutEl, { perspective = true } = {} ) {

	const P = palette();
	const scene = new Scene();

	const crankR = 1.0, rodL = 3.2, boreR = 0.95;
	// the bore spans the piston's full stroke: skirt at bottom dead centre to crown at top dead centre, plus clearance
	const pistonH = 1.0, wristOffset = 0.25;
	const boreBottom = rodL - crankR + wristOffset - pistonH / 2 - 0.1;
	const boreTop = rodL + crankR + wristOffset + pistonH / 2 + 0.6;
	const boreLen = boreTop - boreBottom;

	// cylinder wall, cut open by a plane facing the viewer so the piston shows; the cut face is hatched
	const cut = new Plane( new Vector3( 0, 0, - 1 ), 0 );
	const wallOuter = new CylinderGeometry( boreR + 0.25, boreR + 0.25, boreLen, 64, 1, true );
	const wall = new Group();
	const outer = inkedMesh( wallOuter, { color: '#B9C3CC', clippingPlanes: [ cut ], cap: 'hatch', threshold: 60 } );
	// inner surface faces the bore, so outer + inner form a closed solid and the cut reads as a hatched section
	const inner = new Mesh( flipped( new CylinderGeometry( boreR, boreR, boreLen, 64, 1, true ) ), outer.material );
	wall.add( outer, inner );
	wall.position.y = ( boreTop + boreBottom ) / 2;
	scene.add( wall );

	const piston = inkedMesh( new CylinderGeometry( boreR - 0.02, boreR - 0.02, pistonH, 48 ), { color: P.c1 } );
	scene.add( piston );

	const rod = inkedMesh( new BoxGeometry( 0.28, rodL, 0.22 ), { color: P.c2 } );
	scene.add( rod );

	const crank = new Group();
	const web = inkedMesh( new BoxGeometry( 0.5, crankR + 0.5, 0.3 ), { color: P.c3 } );
	web.position.y = crankR / 2;
	const pin = inkedMesh( new CylinderGeometry( 0.16, 0.16, 0.6, 24 ).rotateX( Math.PI / 2 ), { color: '#888' } );
	pin.position.y = crankR;
	const shaft = inkedMesh( new CylinderGeometry( 0.22, 0.22, 1.2, 32 ).rotateX( Math.PI / 2 ), { color: '#888' } );
	crank.add( web, pin, shaft );
	scene.add( crank );

	const root = new Group();
	root.add( ...scene.children.splice( 0 ) );
	root.position.y = - ( boreTop - crankR - 0.3 ) / 2;
	scene.add( root );

	const camera = perspective ? new PerspectiveCamera( 30, 1, 0.1, 100 ) : new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 100 );
	camera.position.set( 0, 0, 16 );

	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.25, - 0.6, 0 ) ) } );

	function pose( theta ) {

		const px = crankR * Math.sin( theta ), py = crankR * Math.cos( theta );
		const pistonY = py + Math.sqrt( rodL * rodL - px * px ); // exact crank-slider kinematics
		crank.rotation.z = - theta;
		piston.position.set( 0, pistonY + wristOffset, 0 );
		rod.position.set( px / 2, ( py + pistonY ) / 2, 0.28 ); // in front of the crank web, riding on the pin
		rod.rotation.z = Math.atan2( px, pistonY - py ); // lean of the rod from the crank pin up to the wrist pin
		return pistonY;

	}

	const fig = new Figure( container, {
		aspect: 3 / 2,
		animated: true,
		control,
		label: 'A crank turning a connecting rod that drives a piston inside a cut-away cylinder',
		params: { angle: 0, speed: 1, cut: 1 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 2.2 * f.params.speed ) % ( Math.PI * 2 );
			if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 2 ), true );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, aspect = W / H;
			if ( camera.isPerspectiveCamera ) camera.aspect = aspect;
			else {

				const h = 5.2;
				camera.left = - h * aspect;
				camera.right = h * aspect;
				camera.top = h;
				camera.bottom = - h;

			}

			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			cut.constant = f.params.cut > 0.5 ? 0 : 50; // move the plane away to close the cut
			pose( f.params.angle );
			root.updateMatrixWorld( true );

			f.renderScene( scene, camera );

			// labels follow the parts; each fades out when its part turns away or hides
			const s = labelSize( 18 );
			const tag = ( obj, local, text, color, dx ) => {

				const p = project( obj.localToWorld( local.clone() ), camera, W, H );
				if ( ! p.visible ) return;
				line( ctx, p.x, p.y, p.x + dx * 0.8, p.y, color, 1.5 );
				label( ctx, text, p.x + dx, p.y, { color, size: s, align: dx > 0 ? 'left' : 'right' } );

			};

			tag( piston, new Vector3( boreR, 0, 0 ), 'piston', P.c1, 60 );
			tag( rod, new Vector3( - 0.14, 0, 0 ), 'connecting rod', P.c2, - 60 );
			tag( crank, new Vector3( 0.25, crankR * 0.4, 0 ), 'crank', P.c3, 60 );

			const tdc = fadeWindow( Math.cos( f.params.angle ), 0.985, 2, 0.01 );
			label( ctx, 'top dead centre', W / 2, 24, { color: P.text, size: s, alpha: tdc } );

		}
	} );

	fig.angleSlider = fig.slider( angleEl, 'angle', {
		label: 'Crank angle',
		value: 0,
		map: ( t ) => t * Math.PI * 2,
		unmap: ( a ) => a / ( Math.PI * 2 ),
		format: ( t ) => `${ Math.round( t * 360 ) } degrees`,
		color: P.c3
	} );
	if ( cutEl ) fig.segmented( cutEl, 'cut', [ 'Closed', 'Cut open' ], { label: 'Cylinder view' } );

	return fig;

}

/** Reverses winding and normals so a surface faces the other way. */
function flipped( g ) {

	const idx = g.index.array;
	for ( let i = 0; i < idx.length; i += 3 ) {

		const t = idx[ i + 1 ];
		idx[ i + 1 ] = idx[ i + 2 ];
		idx[ i + 2 ] = t;

	}

	const n = g.attributes.normal.array;
	for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}
