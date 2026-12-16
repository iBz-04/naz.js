import { clamp } from '../math.js';

const TAU = Math.PI * 2;

// The tyre: a 28 mm clincher whose casing, seen in cross-section, is an arc of a circle from one
// rim hook to the other. Positions in a cross-section are [ z, y ], with y measured outwards from
// the centre of that circle.
const CASING = 12.6, ANCHOR = 7.8, BEAD = [ 7.7, 312.7 ]; // radius of the casing's arc, half the distance between the points where it leaves the hooks, and the bead's core
const CASING_CENTRE = 316.9 + /*@__PURE__*/ Math.sqrt( CASING * CASING - ANCHOR * ANCHOR ); // radius of the arc's centre from the axle
const CASING_BETA = /*@__PURE__*/ Math.asin( ANCHOR / CASING ), CASING_HALF = CASING * ( Math.PI - CASING_BETA ); // half the arc, as an angle left out and as a length
const TREAD = 2.6, SIDEWALL = 0.8, LINER = 0.6;
const TYRE_RADIUS = CASING_CENTRE + CASING + TREAD;

/**
 * The measures of the tyre, mm: the radius of the casing's arc and of its centre from the axle,
 * half the distance between the hooks, the angle left out of the arc at each hook, half the arc's
 * length, the bead's core as [ z, radius ], the thickness of tread, sidewall and inner lining and
 * the radius of the whole wheel.
 */
export const CLINCHER = {
	casing: CASING, centre: CASING_CENTRE, anchor: ANCHOR, beta: CASING_BETA, half: CASING_HALF, bead: BEAD,
	tread: TREAD, sidewall: SIDEWALL, liner: LINER, radius: TYRE_RADIUS
};

/**
 * The cross-section of a casing pressed flat by the ground. The cords of a casing do not stretch
 * and the air presses evenly on them, so the part that touches the ground lies flat and each free
 * part becomes an arc of a circle that leaves the ground along it and keeps its length.
 *
 * @param {number} squash - How far the ground has come in from the unloaded crown, mm.
 * @param {{flat: number, radius: number}} out - Half the width that lies flat, and the radius of the free arcs.
 * @return {{flat: number, radius: number}}
 */
export function squashedCasing( squash, out ) {

	if ( squash <= 0 ) {

		out.flat = 0;
		out.radius = CASING;
		return out;

	}

	// the arc turns through an angle t from the ground to the hook, which stands H above the ground
	const H = CASING * ( 1 + Math.cos( CASING_BETA ) ) - squash, target = CASING * ( Math.PI - CASING_BETA - Math.sin( CASING_BETA ) );
	let lo = Math.PI - CASING_BETA, hi = TAU - 0.02;
	for ( let i = 0; i < 44; i ++ ) {

		const t = ( lo + hi ) / 2;
		if ( H * ( t - Math.sin( t ) ) / ( 1 - Math.cos( t ) ) < target ) lo = t;
		else hi = t;

	}

	out.radius = H / ( 1 - Math.cos( lo ) );
	out.flat = Math.max( 0, ANCHOR - out.radius * Math.sin( lo ) );
	return out;

}

const SQUASH_MAX = 14, SQUASH_STEPS = 140;

let _squash = null;

/** Flat half-width and arc radius for evenly spaced amounts of squash, worked out once. */
function squashTable() {

	if ( _squash ) return _squash;
	const flat = new Float32Array( SQUASH_STEPS + 1 ), radius = new Float32Array( SQUASH_STEPS + 1 ), o = {};
	for ( let i = 0; i <= SQUASH_STEPS; i ++ ) {

		squashedCasing( i / SQUASH_STEPS * SQUASH_MAX, o );
		flat[ i ] = o.flat;
		radius[ i ] = o.radius;

	}

	return ( _squash = { flat, radius } );

}

/**
 * Reads the table of squashed casings.
 *
 * @param {number} squash - mm.
 * @param {{flat: number, radius: number}} out
 * @return {{flat: number, radius: number}}
 */
export function casingAt( squash, out ) {

	const table = squashTable(), t = clamp( squash / SQUASH_MAX, 0, 1 ) * SQUASH_STEPS, i = Math.min( SQUASH_STEPS - 1, Math.floor( t ) ), w = t - i;
	out.flat = table.flat[ i ] * ( 1 - w ) + table.flat[ i + 1 ] * w;
	out.radius = table.radius[ i ] * ( 1 - w ) + table.radius[ i + 1 ] * w;
	return out;

}

/**
 * How far the ground has pressed into the tyre at a point along it.
 *
 * @param {number} sink - How far the axle has come down, mm.
 * @param {number} phi - Angle round the wheel from the lowest point, radians.
 * @return {number} mm, negative where the tyre is clear of the ground.
 */
export const squashAt = ( sink, phi ) => TYRE_RADIUS - ( TYRE_RADIUS - sink ) / Math.cos( phi );

const SINK_MAX = 11, SINK_STEPS = 110;

let _patch = null;

/**
 * Area of the contact patch for evenly spaced amounts of sinking, worked out once: at every step
 * along the tyre the flattened casing gives the width that touches.
 *
 * @return {Float32Array} mm².
 */
function patchTable() {

	if ( _patch ) return _patch;
	_patch = new Float32Array( SINK_STEPS + 1 );
	const o = {};
	for ( let i = 1; i <= SINK_STEPS; i ++ ) {

		const sink = i / SINK_STEPS * SINK_MAX, reach = Math.acos( ( TYRE_RADIUS - sink ) / TYRE_RADIUS ), steps = 80;
		let area = 0;
		for ( let k = 0; k < steps; k ++ ) {

			const phi = ( k + 0.5 ) / steps * reach, x0 = ( TYRE_RADIUS - sink ) * Math.tan( k / steps * reach ), x1 = ( TYRE_RADIUS - sink ) * Math.tan( ( k + 1 ) / steps * reach );
			area += 4 * casingAt( squashAt( sink, phi ), o ).flat * ( x1 - x0 );

		}

		_patch[ i ] = area;

	}

	return _patch;

}

/**
 * How far a tyre sinks under a load: the patch grows until the air pressing on it carries the load.
 *
 * @param {number} load - N.
 * @param {number} pressure - bar.
 * @return {number} mm.
 */
export function tyreSink( load, pressure ) {

	const table = patchTable(), area = load / ( pressure * 0.1 );
	let i = 0;
	while ( i < SINK_STEPS - 1 && table[ i + 1 ] < area ) i ++;
	return ( i + clamp( ( area - table[ i ] ) / ( table[ i + 1 ] - table[ i ] ), 0, 1 ) ) / SINK_STEPS * SINK_MAX;

}

/**
 * Area of the contact patch of a tyre that has sunk by a given amount.
 *
 * @param {number} sink - mm.
 * @return {number} mm².
 */
export function tyrePatchArea( sink ) {

	const table = patchTable(), t = clamp( sink / SINK_MAX, 0, 1 ) * SINK_STEPS, i = Math.min( SINK_STEPS - 1, Math.floor( t ) );
	return table[ i ] + ( table[ i + 1 ] - table[ i ] ) * ( t - i );

}
