/**
 * Exact outlines of mechanical parts, for drawing in 2D or extruding into 3D.
 *
 * @module explain/shapes
 */

/** Standard pressure angle of involute gear teeth (20 degrees). */
export const PRESSURE_ANGLE = 20 * Math.PI / 180;
const PRESSURE = PRESSURE_ANGLE;
const inv = ( a ) => Math.tan( a ) - a;

/**
 * Outline of an involute spur gear centred at the origin, as a flat [x, y, ...] array.
 * Standard proportions: addendum = m, dedendum = 1.25 m, tooth thickness = πm/2 at the pitch circle.
 *
 * @param {number} teeth
 * @param {number} module
 * @param {number} [samples=10]
 */
export function gearOutline( teeth, module, samples = 10 ) {

	const rp = module * teeth / 2;
	const rb = rp * Math.cos( PRESSURE );
	const ra = rp + module;
	const rf = rp - 1.25 * module;
	const halfBase = Math.PI / ( 2 * teeth ) + inv( PRESSURE ); // half tooth angle measured on the base circle
	const pts = [];

	const flankAngle = ( rho ) => rho <= rb ? halfBase : halfBase - inv( Math.acos( rb / rho ) );

	for ( let k = 0; k < teeth; k ++ ) {

		const c = k * 2 * Math.PI / teeth;
		const r0 = Math.max( rf, Math.min( rb, ra ) );
		// root to base (radial), then the involute flank up to the tip, on both sides
		const rising = [ rf ];
		for ( let i = 0; i <= samples; i ++ ) rising.push( r0 + ( ra - r0 ) * ( i / samples ) ** 1.5 );

		for ( const rho of rising ) {

			const a = c - flankAngle( rho );
			pts.push( rho * Math.cos( a ), rho * Math.sin( a ) );

		}

		for ( let i = rising.length - 1; i >= 0; i -- ) {

			const rho = rising[ i ];
			const a = c + flankAngle( rho );
			pts.push( rho * Math.cos( a ), rho * Math.sin( a ) );

		}

	}

	return { pts, rp, rb, ra, rf };

}
