// Turntable globe with the world's land, its coastlines and latitude/longitude lines: Orbit control with limits and inertia.
import { Scene, PerspectiveCamera, SphereGeometry, BufferGeometry, Float32BufferAttribute, Group, Vector2, Vector3, Mesh, ShapeUtils } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { Figure, Orbit, HeadlightMaterial, silhouette, tint, getStage, palette, label, project, labelSize } from 'naz.js/explain';
import { LAND } from './land.js';

const D = Math.PI / 180;
const onSphere = ( lon, lat, r, out ) => out.push( r * Math.cos( lat * D ) * Math.cos( lon * D ), r * Math.sin( lat * D ), - r * Math.cos( lat * D ) * Math.sin( lon * D ) );

/**
 * The land as a surface on the sphere and its coastlines as line segments. Each outline is
 * triangulated flat in longitude and latitude, then every edge longer than `step` degrees is
 * halved until the triangles are small enough to follow the curve of the globe.
 */
function land( radius, step = 4 ) {

	const surface = [], coast = [];
	const emit = ( a, b, c ) => {

		onSphere( a[ 0 ], a[ 1 ], radius, surface );
		onSphere( b[ 0 ], b[ 1 ], radius, surface );
		onSphere( c[ 0 ], c[ 1 ], radius, surface );

	};

	const mid = ( a, b ) => [ ( a[ 0 ] + b[ 0 ] ) / 2, ( a[ 1 ] + b[ 1 ] ) / 2 ];
	const long = ( a, b ) => Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) > step;
	// an edge is split or not by its own length alone, so neighbouring triangles always agree and no gap opens
	const split = ( a, b, c ) => {

		const ab = long( a, b ), bc = long( b, c ), ca = long( c, a ), n = ab + bc + ca;
		if ( n === 0 ) return emit( a, b, c );
		if ( n === 3 ) {

			const p = mid( a, b ), q = mid( b, c ), r = mid( c, a );
			split( a, p, r );
			split( p, b, q );
			split( r, q, c );
			return split( p, q, r );

		}

		// turn the triangle so that a long edge comes first
		if ( ! ab ) return bc ? split( b, c, a ) : split( c, a, b );
		const p = mid( a, b );
		if ( n === 1 ) {

			split( a, p, c );
			return split( p, b, c );

		}

		if ( bc ) {

			const q = mid( b, c );
			split( p, b, q );
			split( a, p, q );
			return split( a, q, c );

		}

		const r = mid( c, a );
		split( a, p, r );
		split( p, b, c );
		return split( p, c, r );

	};

	for ( const ring of LAND ) {

		const pts = [];
		for ( let i = 0; i < ring.length; i += 2 ) pts.push( new Vector2( ring[ i ] / 100, ring[ i + 1 ] / 100 ) );
		for ( const [ i, j, k ] of ShapeUtils.triangulateShape( pts, [] ) ) {

			const a = [ pts[ i ].x, pts[ i ].y ], b = [ pts[ j ].x, pts[ j ].y ], c = [ pts[ k ].x, pts[ k ].y ];
			// counter-clockwise in longitude and latitude faces out of the globe
			if ( ( b[ 0 ] - a[ 0 ] ) * ( c[ 1 ] - a[ 1 ] ) - ( b[ 1 ] - a[ 1 ] ) * ( c[ 0 ] - a[ 0 ] ) > 0 ) split( a, b, c );
			else split( a, c, b );

		}

		for ( let i = 0; i < pts.length; i ++ ) {

			const a = pts[ i ], b = pts[ ( i + 1 ) % pts.length ];
			// the map closes Antarctica along the edge of the sheet; those edges are not coast
			if ( ( Math.abs( a.x ) > 179.9 && Math.abs( b.x ) > 179.9 ) || ( a.y < - 89.9 && b.y < - 89.9 ) ) continue;
			const n = Math.max( 1, Math.ceil( Math.hypot( a.x - b.x, a.y - b.y ) / 2 ) );
			for ( let k = 0; k < n; k ++ ) {

				onSphere( a.x + ( b.x - a.x ) * k / n, a.y + ( b.y - a.y ) * k / n, radius * 1.0006, coast );
				onSphere( a.x + ( b.x - a.x ) * ( k + 1 ) / n, a.y + ( b.y - a.y ) * ( k + 1 ) / n, radius * 1.0006, coast );

			}

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( surface, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( surface.map( ( v ) => v / radius ), 3 ) );
	return { surface: g, coast };

}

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
		new LineSegmentsGeometry().setPositions( graticule( 1.003 ).attributes.position.array ),
		new LineMaterial( { color: 0xffffff, linewidth: 1 * getStage().pixelRatio, transparent: true, opacity: 0.4 } )
	);

	const earth = land( 1.0015 ), soil = '#EADFB8';
	globe.add( new Mesh( earth.surface, new HeadlightMaterial( { color: soil, strength: 0.4, cap: 'none' } ) ) );
	globe.add( new LineSegments2(
		new LineSegmentsGeometry().setPositions( earth.coast ),
		new LineMaterial( { color: tint( soil, 0.55 ), linewidth: 1.1 * getStage().pixelRatio } )
	) );
	globe.add( lines );
	scene.add( globe );

	const camera = new PerspectiveCamera( 28, 1, 0.1, 100 );
	camera.position.set( 0, 0, 5.2 );

	const control = new Orbit( { yaw: - 0.6, pitch: 0.35, pitchLimits: [ - 1.2, 1.2 ] } );
	const london = new Vector3().setFromSphericalCoords( 1, ( 90 - 51.5 ) * Math.PI / 180, ( 90 - 0.13 ) * Math.PI / 180 );

	return new Figure( container, {
		aspect: 4 / 3,
		control,
		label: 'A globe you can turn, showing the continents with latitude and longitude lines',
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
