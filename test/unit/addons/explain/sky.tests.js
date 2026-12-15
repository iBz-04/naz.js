import { julianDate, sunPosition, moonPosition, siderealTime, skyAt, eccentricAnomaly, orbitPosition } from '../../../../examples/jsm/explain/sky/ephemeris.js';
import { discOverlapArea, solarEclipse, shadowCones, angularRadius } from '../../../../examples/jsm/explain/sky/eclipse.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'sky', () => {

		QUnit.test( 'Sun position matches a published reference', ( assert ) => {

			// 1992 October 13, 0h dynamical time: longitude 199.907°, distance 0.99766 AU
			const s = sunPosition( 2448908.5 );
			close( assert, s.longitude, 199.907, 0.02, 'longitude' );
			close( assert, s.distance, 0.99766, 0.0002, 'distance' );

		} );

		QUnit.test( 'Moon position matches a published reference', ( assert ) => {

			// 1992 April 12, 0h dynamical time: longitude 133.167°, latitude −3.229°, distance 368 410 km
			const m = moonPosition( 2448724.5 );
			close( assert, m.longitude, 133.167, 0.3, 'longitude' );
			close( assert, m.latitude, - 3.229, 0.2, 'latitude' );
			close( assert, m.distance, 368410, 1500, 'distance' );

		} );

		QUnit.test( 'sidereal time and the noon Sun', ( assert ) => {

			close( assert, siderealTime( 2446895.5 ), 197.693195, 1e-5, 'Greenwich sidereal time on 1987 April 10' );
			const noon = skyAt( new Date( Date.UTC( 2025, 2, 20, 12, 7 ) ), 0, 0 );
			close( assert, noon.sun.altitude, 90, 0.5, 'Sun overhead on the equator at the March equinox' );
			const full = skyAt( julianDate( new Date( Date.UTC( 2025, 0, 13, 22, 27 ) ) ), 51.5, 0 );
			assert.ok( full.illuminated > 0.99, `full Moon of 2025 January 13 is lit (${ full.illuminated })` );

		} );

		QUnit.test( 'Kepler orbits', ( assert ) => {

			const E = eccentricAnomaly( 0.5, 0.5 );
			close( assert, E - 0.5 * Math.sin( E ), 0.5, 1e-12, 'Kepler equation' );
			const p = orbitPosition( 1, 0.6, Math.PI );
			close( assert, p.r, 1.6, 1e-12, 'apoapsis distance a(1 + e)' );

		} );

		QUnit.test( 'disc overlap and eclipse types', ( assert ) => {

			close( assert, discOverlapArea( 1, 1, 0 ), Math.PI, 1e-12, 'concentric equal discs' );
			close( assert, discOverlapArea( 1, 1, 2 ), 0, 1e-12, 'touching discs' );
			close( assert, discOverlapArea( 1, 1, 1 ), 2 * Math.PI / 3 - Math.sqrt( 3 ) / 2, 1e-12, 'lens of two unit discs one radius apart' );
			assert.strictEqual( solarEclipse( 1, 1.05, 0.02 ).type, 'total' );
			assert.strictEqual( solarEclipse( 1, 0.9, 0.05 ).type, 'annular' );
			assert.strictEqual( solarEclipse( 1, 1, 1.5 ).type, 'partial' );
			assert.strictEqual( solarEclipse( 1, 1, 2.5 ).type, 'none' );

		} );

		QUnit.test( 'the shadow of the Moon reaches about 374 000 km', ( assert ) => {

			const c = shadowCones( 696000, 1737.4, 1.496e8 );
			close( assert, c.umbraLength, 374400, 2000, 'umbra length' );
			close( assert, angularRadius( 696000, 1.496e8 ) * 180 / Math.PI, 0.2666, 0.001, 'angular radius of the Sun' );

		} );

	} );

} );
