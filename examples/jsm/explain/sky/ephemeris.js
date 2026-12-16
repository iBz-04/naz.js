/**
 * Where the Sun and the Moon are, for sky and orbit figures: low-precision analytic
 * series accurate to about 0.01 degrees for the Sun and a few tenths of a degree for
 * the Moon, sidereal time, and conversion to an observer's horizon.
 *
 * Times are Julian dates (days). Angles in results are degrees unless noted.
 *
 * @module explain/sky/ephemeris
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const J2000 = 2451545.0;

const sind = ( x ) => Math.sin( x * D2R );
const cosd = ( x ) => Math.cos( x * D2R );
const wrap360 = ( x ) => ( ( x % 360 ) + 360 ) % 360;

/**
 * Julian date of a JavaScript Date (UTC).
 *
 * @param {Date} date
 */
export function julianDate( date ) {

	return date.getTime() / 86400000 + 2440587.5;

}

/**
 * JavaScript Date of a Julian date.
 *
 * @param {number} jd
 */
export function dateFromJulian( jd ) {

	return new Date( ( jd - 2440587.5 ) * 86400000 );

}

/**
 * Mean obliquity of the ecliptic in degrees.
 *
 * @param {number} jd
 */
export function obliquity( jd ) {

	return 23.439291 - 0.0130042 * ( jd - J2000 ) / 36525;

}

/**
 * Geocentric position of the Sun.
 *
 * @param {number} jd
 * @return {{longitude: number, latitude: number, distance: number}} Ecliptic longitude and latitude (degrees) and distance (astronomical units).
 */
export function sunPosition( jd ) {

	const n = jd - J2000;
	const L = wrap360( 280.460 + 0.9856474 * n ); // mean longitude
	const g = wrap360( 357.528 + 0.9856003 * n ); // mean anomaly
	const longitude = wrap360( L + 1.915 * sind( g ) + 0.020 * sind( 2 * g ) );
	const distance = 1.00014 - 0.01671 * cosd( g ) - 0.00014 * cosd( 2 * g );
	return { longitude, latitude: 0, distance };

}

/**
 * Geocentric position of the Moon.
 *
 * @param {number} jd
 * @return {{longitude: number, latitude: number, distance: number}} Ecliptic longitude and latitude (degrees) and distance (kilometres).
 */
export function moonPosition( jd ) {

	const T = ( jd - J2000 ) / 36525;
	const longitude = wrap360( 218.32 + 481267.881 * T
		+ 6.29 * sind( 135.0 + 477198.87 * T ) - 1.27 * sind( 259.3 - 413335.36 * T )
		+ 0.66 * sind( 235.7 + 890534.22 * T ) + 0.21 * sind( 269.9 + 954397.74 * T )
		- 0.19 * sind( 357.5 + 35999.05 * T ) - 0.11 * sind( 186.5 + 966404.03 * T ) );
	const latitude = 5.13 * sind( 93.3 + 483202.02 * T ) + 0.28 * sind( 228.2 + 960400.89 * T )
		- 0.28 * sind( 318.3 + 6003.15 * T ) - 0.17 * sind( 217.6 - 407332.21 * T );
	const parallax = 0.9508 + 0.0518 * cosd( 135.0 + 477198.87 * T ) + 0.0095 * cosd( 259.3 - 413335.36 * T )
		+ 0.0078 * cosd( 235.7 + 890534.22 * T ) + 0.0028 * cosd( 269.9 + 954397.74 * T );
	const distance = 6378.14 / Math.sin( parallax * D2R );
	return { longitude, latitude, distance };

}

/**
 * Ecliptic to equatorial coordinates.
 *
 * @param {number} longitude
 * @param {number} latitude
 * @param {number} jd
 * @return {{rightAscension: number, declination: number}} Degrees, right ascension in [0, 360).
 */
export function eclipticToEquatorial( longitude, latitude, jd ) {

	const e = obliquity( jd ) * D2R, l = longitude * D2R, b = latitude * D2R;
	const ra = Math.atan2( Math.sin( l ) * Math.cos( e ) - Math.tan( b ) * Math.sin( e ), Math.cos( l ) );
	const dec = Math.asin( Math.sin( b ) * Math.cos( e ) + Math.cos( b ) * Math.sin( e ) * Math.sin( l ) );
	return { rightAscension: wrap360( ra * R2D ), declination: dec * R2D };

}

/**
 * Greenwich mean sidereal time in degrees.
 *
 * @param {number} jd
 */
export function siderealTime( jd ) {

	const T = ( jd - J2000 ) / 36525;
	return wrap360( 280.46061837 + 360.98564736629 * ( jd - J2000 ) + 0.000387933 * T * T );

}

/**
 * Equatorial to horizon coordinates for an observer.
 *
 * @param {number} rightAscension - Degrees.
 * @param {number} declination - Degrees.
 * @param {number} latitude - Observer latitude, degrees north.
 * @param {number} longitude - Observer longitude, degrees east.
 * @param {number} jd
 * @return {{altitude: number, azimuth: number}} Degrees; azimuth from north through east.
 */
export function equatorialToHorizon( rightAscension, declination, latitude, longitude, jd ) {

	const H = ( siderealTime( jd ) + longitude - rightAscension ) * D2R; // local hour angle
	const phi = latitude * D2R, d = declination * D2R;
	const alt = Math.asin( Math.sin( phi ) * Math.sin( d ) + Math.cos( phi ) * Math.cos( d ) * Math.cos( H ) );
	const az = Math.atan2( - Math.sin( H ) * Math.cos( d ), Math.cos( phi ) * Math.sin( d ) - Math.sin( phi ) * Math.cos( d ) * Math.cos( H ) );
	return { altitude: alt * R2D, azimuth: wrap360( az * R2D ) };

}

/**
 * Altitude and azimuth of the Sun and the Moon for an observer, with the Moon's
 * illuminated fraction and the angle between the two seen from Earth.
 *
 * @param {Date|number} time - Date or Julian date.
 * @param {number} latitude - Degrees north.
 * @param {number} longitude - Degrees east.
 */
export function skyAt( time, latitude, longitude ) {

	const jd = typeof time === 'number' ? time : julianDate( time );
	const s = sunPosition( jd ), m = moonPosition( jd );
	const se = eclipticToEquatorial( s.longitude, s.latitude, jd );
	const me = eclipticToEquatorial( m.longitude, m.latitude, jd );
	const elongation = Math.acos( cosd( m.latitude ) * cosd( m.longitude - s.longitude ) ) * R2D;
	return {
		jd,
		sun: Object.assign( { distance: s.distance }, equatorialToHorizon( se.rightAscension, se.declination, latitude, longitude, jd ), se ),
		moon: Object.assign( { distance: m.distance }, equatorialToHorizon( me.rightAscension, me.declination, latitude, longitude, jd ), me ),
		elongation,
		illuminated: ( 1 - cosd( elongation ) ) / 2
	};

}

/**
 * Unit vector (x east, y up, z south) towards altitude/azimuth, for placing the Sun
 * or the Moon in a horizon-frame scene with y up.
 *
 * @param {number} altitude - Degrees.
 * @param {number} azimuth - Degrees from north through east.
 * @param {Object} [out] - Object with a `set(x, y, z)` method, e.g. a Vector3.
 */
export function horizonDirection( altitude, azimuth, out ) {

	const a = altitude * D2R, z = azimuth * D2R;
	const x = Math.cos( a ) * Math.sin( z ), y = Math.sin( a ), s = - Math.cos( a ) * Math.cos( z );
	if ( out ) return out.set( x, y, s );
	return [ x, y, s ];

}

/**
 * Solves Kepler's equation M = E − e sin E for the eccentric anomaly by Newton's method.
 *
 * @param {number} M - Mean anomaly, radians.
 * @param {number} e - Eccentricity in [0, 1).
 * @return {number} Eccentric anomaly, radians.
 */
export function eccentricAnomaly( M, e ) {

	let E = e < 0.8 ? M : Math.PI;
	for ( let i = 0; i < 30; i ++ ) {

		const d = ( E - e * Math.sin( E ) - M ) / ( 1 - e * Math.cos( E ) );
		E -= d;
		if ( Math.abs( d ) < 1e-12 ) break;

	}

	return E;

}

/**
 * Position on a Keplerian orbit in its own plane, focus at the origin, periapsis on +x.
 *
 * @param {number} a - Semi-major axis.
 * @param {number} e - Eccentricity.
 * @param {number} M - Mean anomaly, radians.
 * @return {{x: number, y: number, r: number, trueAnomaly: number}}
 */
export function orbitPosition( a, e, M ) {

	const E = eccentricAnomaly( M, e );
	const x = a * ( Math.cos( E ) - e );
	const y = a * Math.sqrt( 1 - e * e ) * Math.sin( E );
	return { x, y, r: Math.hypot( x, y ), trueAnomaly: Math.atan2( y, x ) };

}
