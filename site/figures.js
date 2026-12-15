// The site's plates, drawn as engravings: black ink hatching on white paper,
// labels in the text face, proportioned like the illustrations of a printed book.
import { Scene, PerspectiveCamera, CylinderGeometry, BoxGeometry, SphereGeometry, LatheGeometry, Group, Vector2, Vector3 } from 'naz.js';
import { Figure, Orbit, engraved, EngravingMaterial, parts, project, label } from 'naz.js/explain';

const INK = '#111111';
const TYPE = { family: '"Baskervville", Georgia, serif', style: 'italic', weight: 400, color: INK, halo: 4, haloColor: '#ffffff' };

const labelSize = ( f ) => Math.max( 14, Math.min( 20, f.width / 26 ) );

// --- preface: a pair of meshing spur gears --------------------------------------------------------

export function gearsEngraving( container ) {

	const scene = new Scene();
	const N1 = 12, N2 = 20, m = 0.32;
	// machined gears: toothed rim, thinner web with lightening holes, keyed hub
	const geoA = parts.spurGearGeometry( { teeth: N1, module: m, thickness: 0.62 } ), geoB = parts.spurGearGeometry( { teeth: N2, module: m, thickness: 0.62 } );
	const a = { g: geoA.userData.gear }, b = { g: geoB.userData.gear };
	const opts = { hatch: 'around', axis: [ 0, 0, 1 ], density: 150, crossAxis: [ 1, - 1, 0 ], crossDensity: 9, threshold: 40, line: 1.1 };
	const g1 = engraved( geoA, opts ), g2 = engraved( geoB, opts );
	const d = a.g.rp + b.g.rp;
	g1.position.x = - d * N1 / ( N1 + N2 ) - 0.15;
	g2.position.x = g1.position.x + d;
	const axle = ( geo ) => engraved( parts.keyedShaftGeometry( { radius: geo.userData.bore, length: 1.9, keyLength: 0.8 } ), { hatch: 'around', axis: [ 0, 0, 1 ], density: 24, line: 1.1 } );
	const axle1 = axle( geoA ), axle2 = axle( geoB );

	const left = g1.position.x - a.g.ra, right = g2.position.x + b.g.ra;
	const train = new Group(), wheel1 = new Group(), wheel2 = new Group();
	wheel1.add( g1, axle1 );
	wheel2.add( g2, axle2 );
	wheel1.position.copy( g1.position );
	wheel2.position.copy( g2.position );
	g1.position.set( 0, 0, 0 );
	g2.position.set( 0, 0, 0 );
	train.add( wheel1, wheel2 );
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
			wheel1.rotation.z = t;
			wheel2.rotation.z = Math.PI + Math.PI / N2 - t * N1 / N2; // keeps the teeth in mesh
			root.updateMatrixWorld( true );
			f.renderScene( scene, camera );

			const s = labelSize( f );
			const at = ( obj, v ) => project( obj.localToWorld( v.clone() ), camera, f.width, f.height );
			// captions beneath each gear, like the legend of a plate
			const cap = ( g, gear, text ) => {

				const p = at( train, new Vector3( g.position.x, - gear.ra * 1.05, 0 ) );
				label( ctx, text, p.x, p.y + s, Object.assign( { size: s, align: 'center' }, TYPE ) );

			};

			cap( wheel1, a.g, '12 teeth' );
			cap( wheel2, b.g, '20 teeth' );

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

	// the rings of a real armillary are flat brass bands: wide ones lie in their own plane, like the
	// horizon and the ecliptic, and tall ones stand on edge, like the meridian and the equator
	const band = ( radius, across, tall ) => parts.revolve( [[ radius - across / 2, - tall / 2 ], [ radius + across / 2, - tall / 2 ], [ radius + across / 2, tall / 2 ], [ radius - across / 2, tall / 2 ], [ radius - across / 2, - tall / 2 ]], 160 );
	const ringOpts = { axis: [ 0, 1, 0 ], density: 40, tone: 1.2, threshold: 50, line: 1 };
	const meridian = engraved( band( 1.25, 0.07, 0.11 ).rotateX( Math.PI / 2 ), ringOpts );
	const horizon = engraved( band( 1.36, 0.2, 0.035 ), ringOpts );
	const equator = engraved( band( 1.18, 0.035, 0.1 ), ringOpts );
	const ecliptic = engraved( band( 1.17, 0.03, 0.16 ).rotateZ( 23.4 * Math.PI / 180 ), ringOpts );
	const tropicN = engraved( band( 1.08, 0.03, 0.05 ).translate( 0, 0.47, 0 ), ringOpts );
	const tropicS = engraved( band( 1.08, 0.03, 0.05 ).translate( 0, - 0.47, 0 ), ringOpts );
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

export { EngravingMaterial };
