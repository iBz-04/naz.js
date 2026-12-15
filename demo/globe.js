// Turntable globe with latitude/longitude lines: Orbit control with limits and inertia.
import { Scene, PerspectiveCamera, SphereGeometry, BufferGeometry, Float32BufferAttribute, Group, Vector3, Mesh } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { Figure, Orbit, HeadlightMaterial, silhouette, tint, getStage, palette, label, project, labelSize } from 'naz.js/explain';

function graticule( r, step = 15 ) {

	const pos = [];
	const d = Math.PI / 180;
	for ( let lat = - 75; lat <= 75; lat += step ) for ( let lon = 0; lon < 360; lon += 3 ) {

		const p = ( la, lo ) => [ r * Math.cos( la * d ) * Math.cos( lo * d ), r * Math.sin( la * d ), - r * Math.cos( la * d ) * Math.sin( lo * d ) ];
		pos.push( ...p( lat, lon ), ...p( lat, lon + 3 ) );

	}

	for ( let lon = 0; lon < 360; lon += step ) for ( let lat = - 90; lat < 90; lat += 3 ) {

		const p = ( la, lo ) => [ r * Math.cos( la * d ) * Math.cos( lo * d ), r * Math.sin( la * d ), - r * Math.cos( la * d ) * Math.sin( lo * d ) ];
		pos.push( ...p( lat, lon ), ...p( lat + 3, lon ) );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return g;

}

export function globeFigure( container ) {

	const P = palette();
	const scene = new Scene();
	const globe = new Group();
	const sphereGeo = new SphereGeometry( 1, 96, 48 );
	globe.add( new Mesh( sphereGeo, new HeadlightMaterial( { color: P.c3, strength: 0.4, cap: 'none' } ) ) );
	globe.add( silhouette( sphereGeo, { color: tint( P.c3 ) } ) );

	const lines = new LineSegments2(
		new LineSegmentsGeometry().setPositions( graticule( 1.002 ).attributes.position.array ),
		new LineMaterial( { color: 0xffffff, linewidth: 1 * getStage().pixelRatio, transparent: true, opacity: 0.55 } )
	);
	globe.add( lines );
	scene.add( globe );

	const camera = new PerspectiveCamera( 28, 1, 0.1, 100 );
	camera.position.set( 0, 0, 5.2 );

	const control = new Orbit( { yaw: - 0.6, pitch: 0.35, pitchLimits: [ - 1.2, 1.2 ] } );
	const london = new Vector3().setFromSphericalCoords( 1, ( 90 - 51.5 ) * Math.PI / 180, ( 90 - 0.13 ) * Math.PI / 180 );

	return new Figure( container, {
		aspect: 4 / 3,
		control,
		label: 'A globe you can turn, with latitude and longitude lines',
		draw( f, ctx ) {

			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			globe.quaternion.copy( control.quaternion );
			globe.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			const world = globe.localToWorld( london.clone() );
			const facing = world.clone().normalize().dot( camera.position.clone().sub( world ).normalize() );
			if ( facing > 0 ) {

				const p = project( world, camera, f.width, f.height );
				ctx.fillStyle = P.c0;
				ctx.beginPath();
				ctx.arc( p.x, p.y, 4, 0, Math.PI * 2 );
				ctx.fill();
				label( ctx, 'London', p.x + 8, p.y, { color: P.ink, size: labelSize( 16 ), align: 'left', alpha: Math.min( 1, facing * 4 ) } );

			}

		}
	} );

}
