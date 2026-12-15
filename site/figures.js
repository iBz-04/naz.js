// The site's three plates, drawn as engravings: black ink hatching on white paper,
// labels in the text face, proportioned like the illustrations of a printed book.
import {
	Scene, PerspectiveCamera, CylinderGeometry, BoxGeometry, TorusGeometry, SphereGeometry, LatheGeometry,
	ExtrudeGeometry, Shape, Path, Group, Plane, Vector2, Vector3, Quaternion, Euler, Mesh
} from 'naz.js';
import { Figure, ArcBall, Orbit, engraved, EngravingMaterial, gearOutline, project, label, line } from 'naz.js/explain';

const INK = '#111111';
const TYPE = { family: '"Baskervville", Georgia, serif', style: 'italic', weight: 400, color: INK, halo: 4, haloColor: '#ffffff' };

function tag( ctx, p, text, dx, size ) {

	if ( ! p.visible ) return;
	const x1 = p.x + dx * 0.78;
	line( ctx, p.x, p.y, x1, p.y, INK, 0.9 );
	label( ctx, text, p.x + dx, p.y, Object.assign( { size, align: dx > 0 ? 'left' : 'right' }, TYPE ) );

}

const labelSize = ( f ) => Math.max( 14, Math.min( 20, f.width / 26 ) );

// --- masthead: crank, connecting rod and piston in a cut-away cylinder ------------------------

export function engineEngraving( container ) {

	const scene = new Scene();
	const crankR = 1.0, rodL = 3.2, boreR = 0.95, pistonH = 1.0, wristOffset = 0.25;
	const boreBottom = rodL - crankR + wristOffset - pistonH / 2 - 0.1;
	const boreTop = rodL + crankR + wristOffset + pistonH / 2 + 0.6;
	const boreLen = boreTop - boreBottom;
	const cut = new Plane( new Vector3( 0, 0, - 1 ), 0 );

	const wall = new Group();
	const wallOpts = { hatch: 'around', axis: [ 0, 1, 0 ], density: 110, crossDensity: 9, cap: true, clippingPlanes: [ cut ], threshold: 60 };
	const outer = engraved( new CylinderGeometry( boreR + 0.25, boreR + 0.25, boreLen, 96, 1, true ), wallOpts );
	const inner = new Mesh( flipped( new CylinderGeometry( boreR, boreR, boreLen, 96, 1, true ) ), outer.mesh.material );
	wall.add( outer, inner );
	wall.position.y = ( boreTop + boreBottom ) / 2;

	const piston = engraved( new CylinderGeometry( boreR - 0.02, boreR - 0.02, pistonH, 72 ), { hatch: 'around', density: 80, crossDensity: 10, tone: 1.1 } );
	const rod = engraved( new BoxGeometry( 0.28, rodL, 0.22 ), { axis: [ 1, 0, 0.6 ], density: 26, tone: 1.15 } );

	const crank = new Group();
	const web = engraved( new BoxGeometry( 0.5, crankR + 0.5, 0.3 ), { axis: [ 1, 1, 0 ], density: 22, tone: 1.2 } );
	web.position.y = crankR / 2;
	const pin = engraved( new CylinderGeometry( 0.16, 0.16, 0.6, 32 ).rotateX( Math.PI / 2 ), { hatch: 'around', axis: [ 0, 0, 1 ], density: 28 } );
	pin.position.y = crankR;
	const shaft = engraved( new CylinderGeometry( 0.22, 0.22, 1.2, 40 ).rotateX( Math.PI / 2 ), { hatch: 'around', axis: [ 0, 0, 1 ], density: 36 } );
	crank.add( web, pin, shaft );

	const root = new Group();
	root.add( wall, piston, rod, crank );
	root.position.y = - ( boreTop - crankR - 0.3 ) / 2 + 0.55;
	scene.add( root );

	const camera = new PerspectiveCamera( 24, 1, 0.1, 100 );
	camera.position.set( 0, 0, 15.5 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.3, - 0.65, 0 ) ) } );

	function pose( theta ) {

		const px = crankR * Math.sin( theta ), py = crankR * Math.cos( theta );
		const pistonY = py + Math.sqrt( rodL * rodL - px * px );
		crank.rotation.z = - theta;
		piston.position.set( 0, pistonY + wristOffset, 0 );
		rod.position.set( px / 2, ( py + pistonY ) / 2, 0.28 );
		rod.rotation.z = Math.atan2( px, pistonY - py );

	}

	return new Figure( container, {
		aspect: 0.97,
		animated: true,
		control,
		label: 'Engraving of a crank turning a connecting rod that drives a piston in a cut-away cylinder',
		params: { angle: 0.6 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 0.9 ) % ( Math.PI * 2 );

		},
		draw( f, ctx ) {

			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			pose( f.params.angle );
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			const s = labelSize( f );
			const at = ( obj, v ) => project( obj.localToWorld( v.clone() ), camera, f.width, f.height );
			tag( ctx, at( piston, new Vector3( boreR, 0, 0 ) ), 'piston', f.width * 0.13, s );
			tag( ctx, at( rod, new Vector3( - 0.14, 0, 0 ) ), 'connecting rod', - f.width * 0.13, s );
			tag( ctx, at( crank, new Vector3( 0.3, crankR * 0.35, 0 ) ), 'crank', f.width * 0.2, s );

		}
	} );

}

// --- preface: a pair of meshing spur gears --------------------------------------------------------

function gearGeometry( teeth, module, thickness ) {

	const g = gearOutline( teeth, module, 8 );
	const shape = new Shape();
	shape.moveTo( g.pts[ 0 ], g.pts[ 1 ] );
	for ( let i = 2; i < g.pts.length; i += 2 ) shape.lineTo( g.pts[ i ], g.pts[ i + 1 ] );
	shape.closePath();
	const bore = new Path();
	bore.absarc( 0, 0, g.rf * 0.22, 0, Math.PI * 2, true );
	shape.holes.push( bore );
	// lightening holes between hub and rim, as cast gears have
	const holes = teeth > 14 ? 5 : 0;
	for ( let k = 0; k < holes; k ++ ) {

		const a = k * Math.PI * 2 / holes, r = g.rf * 0.58, h = new Path();
		h.absarc( r * Math.cos( a ), r * Math.sin( a ), g.rf * 0.17, 0, Math.PI * 2, true );
		shape.holes.push( h );

	}

	const geo = new ExtrudeGeometry( shape, { depth: thickness, bevelEnabled: false, curveSegments: 24 } );
	geo.translate( 0, 0, - thickness / 2 );
	return { geo, g };

}

export function gearsEngraving( container ) {

	const scene = new Scene();
	const N1 = 12, N2 = 20, m = 0.32;
	const a = gearGeometry( N1, m, 0.55 ), b = gearGeometry( N2, m, 0.55 );
	const opts = { hatch: 'around', axis: [ 0, 0, 1 ], density: 150, crossAxis: [ 1, - 1, 0 ], crossDensity: 9, threshold: 40, line: 1.1, silhouettes: false }; // flat parts: crease lines outline them fully
	const g1 = engraved( a.geo, opts ), g2 = engraved( b.geo, opts );
	const d = a.g.rp + b.g.rp;
	g1.position.x = - d * N1 / ( N1 + N2 ) - 0.15;
	g2.position.x = g1.position.x + d;
	const axle1 = engraved( new CylinderGeometry( a.g.rf * 0.22, a.g.rf * 0.22, 1.5, 32 ).rotateX( Math.PI / 2 ), { hatch: 'around', axis: [ 0, 0, 1 ], density: 24 } );
	const axle2 = engraved( new CylinderGeometry( b.g.rf * 0.22 * N2 / N1 * 0.6, b.g.rf * 0.22 * N2 / N1 * 0.6, 1.5, 32 ).rotateX( Math.PI / 2 ), { hatch: 'around', axis: [ 0, 0, 1 ], density: 24 } );
	axle1.position.copy( g1.position );
	axle2.position.copy( g2.position );

	const left = g1.position.x - a.g.ra, right = g2.position.x + b.g.ra;
	const train = new Group();
	train.add( g1, g2, axle1, axle2 );
	train.position.x = - ( left + right ) / 2;
	const root = new Group();
	root.add( train );
	root.rotation.set( - 0.55, 0.35, 0.08 );
	scene.add( root );

	const camera = new PerspectiveCamera( 22, 1, 0.1, 100 );
	camera.position.set( 0, 0, 27 );

	return new Figure( container, {
		aspect: 506 / 440,
		animated: true,
		label: 'Engraving of two spur gears in mesh',
		params: {},
		draw( f, ctx ) {

			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			const t = f.time * 0.6;
			g1.rotation.z = t;
			g2.rotation.z = Math.PI + Math.PI / N2 - t * N1 / N2; // keeps the teeth in mesh
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			const s = labelSize( f );
			const at = ( obj, v ) => project( obj.localToWorld( v.clone() ), camera, f.width, f.height );
			// captions beneath each gear, like the legend of a plate
			const cap = ( g, gear, text ) => {

				const p = at( train, new Vector3( g.position.x, - gear.ra * 1.05, 0 ) );
				label( ctx, text, p.x, p.y + s, Object.assign( { size: s, align: 'center' }, TYPE ) );

			};

			cap( g1, a.g, '12 teeth' );
			cap( g2, b.g, '20 teeth' );

		}
	} );

}

// --- principles: an armillary sphere ---------------------------------------------------------------

export function armillaryEngraving( container ) {

	const scene = new Scene();
	const instrument = new Group();

	const globe = engraved( new SphereGeometry( 0.62, 96, 48 ), { hatch: 'around', axis: [ 0, 1, 0 ], density: 90, crossDensity: 14, tone: 1.15 } );
	const tilt = new Group();
	tilt.rotation.z = 23.4 * Math.PI / 180;
	tilt.add( globe );

	const ringOpts = { axis: [ 0, 1, 0 ], density: 40, tone: 1.2, threshold: 80, line: 1 };
	const meridian = engraved( new TorusGeometry( 1.25, 0.045, 12, 160 ), ringOpts );
	const horizon = engraved( new TorusGeometry( 1.32, 0.06, 12, 160 ).rotateX( Math.PI / 2 ), ringOpts );
	const equator = engraved( new TorusGeometry( 1.18, 0.035, 10, 160 ).rotateX( Math.PI / 2 ), ringOpts );
	const ecliptic = engraved( new TorusGeometry( 1.18, 0.05, 10, 160 ).rotateX( Math.PI / 2 ).rotateZ( 23.4 * Math.PI / 180 ), ringOpts );
	const tropicN = engraved( new TorusGeometry( 1.08, 0.025, 8, 140 ).rotateX( Math.PI / 2 ).translate( 0, 0.47, 0 ), ringOpts );
	const tropicS = engraved( new TorusGeometry( 1.08, 0.025, 8, 140 ).rotateX( Math.PI / 2 ).translate( 0, - 0.47, 0 ), ringOpts );
	const spin = new Group();
	spin.add( equator, ecliptic, tropicN, tropicS );
	const axis = engraved( new CylinderGeometry( 0.025, 0.025, 2.9, 12 ), { hatch: 'around', density: 12 } );
	const cage = new Group();
	cage.rotation.z = 23.4 * Math.PI / 180;
	cage.add( spin, axis );
	instrument.add( tilt, meridian, cage, horizon );

	// pedestal turned on a lathe: column, knop and spreading foot
	const profile = [
		[ 0.0, - 1.42 ], [ 0.12, - 1.42 ], [ 0.1, - 1.6 ], [ 0.07, - 1.8 ], [ 0.13, - 1.9 ], [ 0.07, - 2.0 ],
		[ 0.07, - 2.35 ], [ 0.2, - 2.45 ], [ 0.45, - 2.6 ], [ 0.62, - 2.72 ], [ 0.62, - 2.8 ], [ 0.0, - 2.8 ]
	].reverse().map( ( [ x, y ] ) => new Vector2( x, y ) ); // listed top-down for reading; the lathe wants bottom-up for outward faces
	const pedestal = engraved( new LatheGeometry( profile, 72 ), { hatch: 'around', axis: [ 0, 1, 0 ], density: 70, crossDensity: 16, threshold: 50, tone: 0.8, ambient: 0.35 } );
	const yoke = engraved( new BoxGeometry( 0.08, 0.28, 0.08 ).translate( 0, - 1.36, 0 ), { density: 30 } );

	const root = new Group();
	root.add( instrument, pedestal, yoke );
	root.position.y = 0.62;
	scene.add( root );

	const camera = new PerspectiveCamera( 26, 1, 0.1, 100 );
	camera.position.set( 0, 0, 11.2 );
	const control = new Orbit( { yaw: - 0.5, pitch: 0.22, pitchLimits: [ - 0.1, 0.6 ] } );

	return new Figure( container, {
		aspect: 633 / 778,
		animated: true,
		control,
		label: 'Engraving of an armillary sphere on a turned pedestal',
		params: {},
		draw( f ) {

			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			globe.rotation.y = f.time * 0.35;
			spin.rotation.y = f.time * 0.12;
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

		}
	} );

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

export { EngravingMaterial };
