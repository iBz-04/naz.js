/**
 * Geometry of shadows and of one disc passing over another, for eclipse figures.
 *
 * @module explain/sky/eclipse
 */

/**
 * Angular radius (radians) of a sphere of `radius` seen from `distance`.
 *
 * @param {number} radius
 * @param {number} distance
 */
export function angularRadius( radius, distance ) {

	return Math.asin( Math.min( 1, radius / distance ) );

}

/**
 * Area of the overlap of two discs of radii r1 and r2 whose centres are d apart.
 *
 * @param {number} r1
 * @param {number} r2
 * @param {number} d
 * @return {number}
 */
export function discOverlapArea( r1, r2, d ) {

	if ( d >= r1 + r2 ) return 0;
	if ( d <= Math.abs( r1 - r2 ) ) return Math.PI * Math.min( r1, r2 ) ** 2;
	const a1 = Math.acos( ( d * d + r1 * r1 - r2 * r2 ) / ( 2 * d * r1 ) );
	const a2 = Math.acos( ( d * d + r2 * r2 - r1 * r1 ) / ( 2 * d * r2 ) );
	const k = Math.sqrt( ( - d + r1 + r2 ) * ( d + r1 - r2 ) * ( d - r1 + r2 ) * ( d + r1 + r2 ) );
	return r1 * r1 * a1 + r2 * r2 * a2 - 0.5 * k;

}

/**
 * How much of the Sun's disc a Moon of apparent radius `moonRadius` covers when the
 * centres are `separation` apart (all in the same angular unit).
 *
 * @param {number} sunRadius
 * @param {number} moonRadius
 * @param {number} separation
 * @return {{obscuration: number, magnitude: number, type: string}} Obscuration is the covered fraction of the
 *     Sun's area; magnitude is the covered fraction of its diameter; type is 'none', 'partial', 'annular' or 'total'.
 */
export function solarEclipse( sunRadius, moonRadius, separation ) {

	const obscuration = discOverlapArea( sunRadius, moonRadius, separation ) / ( Math.PI * sunRadius * sunRadius );
	const magnitude = Math.max( 0, ( sunRadius + moonRadius - separation ) / ( 2 * sunRadius ) );
	let type = 'none';
	if ( separation < sunRadius + moonRadius ) type = 'partial';
	if ( separation <= Math.abs( sunRadius - moonRadius ) ) type = moonRadius >= sunRadius ? 'total' : 'annular';
	return { obscuration, magnitude, type };

}

/**
 * Shadow cones behind a body of radius r lit by a source of radius R at distance d
 * (all in the same length unit).
 *
 * @param {number} R
 * @param {number} r
 * @param {number} d
 * @return {{umbraLength: number, penumbraApex: number, umbraRadiusAt: function(number): number, penumbraRadiusAt: function(number): number}}
 *     `umbraLength` is how far behind the body the umbra ends; `penumbraApex` is how far in front of the body (towards
 *     the source) the penumbra's cone meets; the two functions give the shadow radii at a distance x behind the body.
 */
export function shadowCones( R, r, d ) {

	const umbraLength = d * r / ( R - r );
	const penumbraApex = d * r / ( R + r );
	return {
		umbraLength,
		penumbraApex,
		umbraRadiusAt: ( x ) => Math.max( 0, r * ( 1 - x / umbraLength ) ),
		penumbraRadiusAt: ( x ) => r * ( 1 + x / penumbraApex )
	};

}
