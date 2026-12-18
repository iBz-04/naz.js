// The models and shapes behind the chapter on fear: the circuit from the eye through the amygdala's nuclei to the body, the hormones
// that follow over the next hour, and the geometry that the figures need beyond the measured meshes, which is the amygdala divided
// into its nuclei, the grey matter around the aqueduct, and the paths that signals and blood take.
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3 } from 'naz.js';
import { ROUTE } from './model.js';

export { ROUTE };

// --- the circuit, in milliseconds -------------------------------------------------------------

/**
 * The fear circuit with the amygdala divided into the nuclei that do its work: the lateral nucleus where the senses arrive, the
 * basal nucleus that adds the hippocampus's sense of place, and the central nucleus that sends the alarm out to the hypothalamus
 * and the periaqueductal grey, with the prefrontal cortex holding the central nucleus back through the intercalated cells between
 * them. Every region's activity runs from 0 to 1 and follows its input with its own time constant (assumed), and the arrival times
 * are those of `ROUTE`.
 */
export class Circuit {

	constructor() {

		this.control = 1; // the prefrontal hold, 1 as in a calm adult
		this.reset();

	}

	reset() {

		this.t = 0;
		this.seen = null;
		this.a = { thalamus: 0, cortex: 0, known: 0, lateral: 0, basal: 0, central: 0, itc: 0, prefrontal: 0, hippocampus: 0, hypothalamus: 0, pag: 0 };
		this.nerves = 0; // the sympathetic nerves' drive, 0 to 1
		this.adrenaline = 0; // in the blood, 0 to 1
		this.heart = 70; // beats a minute
		this.pupil = 3.5; // millimetres
		this.freeze = 0; // 0 to 1
		return this;

	}

	/** Something comes into view: a snake if `threat`, otherwise a stick of the same shape. */
	show( threat ) {

		this.reset();
		this.seen = { threat };

	}

	/** @param {number} dt - Milliseconds. */
	step( dt ) {

		const t = this.t += dt, a = this.a, on = ( d ) => this.seen && t >= d ? 1 : 0, threat = this.seen && this.seen.threat ? 1 : 0;
		const follow = ( key, target, tau ) => {

			a[ key ] += ( target - a[ key ] ) * ( 1 - Math.exp( - dt / tau ) );

		};

		const sig = ( x ) => 1 / ( 1 + Math.exp( - 7 * ( x - 0.5 ) ) );
		follow( 'thalamus', on( ROUTE.thalamus ) * ( t < ROUTE.thalamus + 300 ? 1 : 0.7 ), 12 );
		follow( 'cortex', on( ROUTE.cortex ), 20 );
		follow( 'known', on( ROUTE.known ), 25 );
		follow( 'hippocampus', on( ROUTE.known + 40 ) * 0.6, 60 ); // the place: a path in the open, where snakes may be
		follow( 'prefrontal', on( ROUTE.judged ) * ( 1 - threat ), 60 );
		const fast = on( ROUTE.fast ) * a.thalamus, slow = on( ROUTE.slow ) * a.known * threat;
		follow( 'lateral', sig( 1.3 * fast + 1.2 * slow ) * ( this.seen ? 1 : 0 ), 20 );
		follow( 'basal', sig( 1.1 * a.lateral + 0.3 * a.hippocampus ), 25 );
		follow( 'itc', sig( 1.4 * this.control * a.prefrontal ), 30 );
		follow( 'central', sig( 1.25 * a.basal + 0.25 * a.lateral - 1.6 * a.itc ), 30 );
		follow( 'hypothalamus', a.central, 80 );
		follow( 'pag', a.central, 40 );
		this.nerves += ( a.hypothalamus - this.nerves ) * ( 1 - Math.exp( - dt / 600 ) );
		this.adrenaline += ( a.hypothalamus * 0.9 - this.adrenaline ) * ( 1 - Math.exp( - dt / ( a.hypothalamus > this.adrenaline ? 4000 : 20000 ) ) );
		this.heart += ( 70 + 30 * this.nerves + 25 * this.adrenaline - this.heart ) * ( 1 - Math.exp( - dt / 700 ) );
		this.pupil += ( 3.5 + 2.5 * this.nerves - this.pupil ) * ( 1 - Math.exp( - dt / 500 ) );
		this.freeze += ( a.pag - this.freeze ) * ( 1 - Math.exp( - dt / 150 ) );

	}

}

/**
 * Runs the circuit through one sighting and keeps what it did: every region each 2 ms through the first 600 ms, and the body each
 * 50 ms through 30 seconds.
 */
export function sighting( threat, control ) {

	const c = new Circuit();
	c.control = control;
	c.show( threat );
	const early = [], late = [];
	for ( let t = 0; t < 30000; t ++ ) {

		c.step( 1 );
		if ( t < 600 && t % 2 === 0 ) early.push( { ...c.a } );
		if ( t % 50 === 0 ) late.push( { heart: c.heart, adrenaline: c.adrenaline, nerves: c.nerves, pupil: c.pupil, freeze: c.freeze } );

	}

	return { early, late };

}

/** How much alarm the central nucleus is still sending a second after a stick is seen, for a prefrontal hold. */
export function leftover( control ) {

	const c = new Circuit();
	c.control = control;
	c.show( false );
	for ( let t = 0; t < 1000; t ++ ) c.step( 1 );
	return c.a.central;

}

// --- the hormones, in minutes -----------------------------------------------------------------

/**
 * The hypothalamus, the pituitary gland and the adrenal cortex: a stress makes the hypothalamus release CRH, which makes the pituitary
 * release ACTH into the blood, which makes the adrenal cortex release cortisol, and cortisol in turn quiets the hypothalamus and the
 * pituitary. The time constants are assumptions chosen so that cortisol peaks 20 to 40 minutes after a stress begins and is back
 * to its resting level 40 to 60 minutes after it ends, as Dickerson and Kemeny (2004) found across 208 studies.
 */
export class Hormones {

	constructor() {

		this.reset();

	}

	reset() {

		this.crh = 0.1;
		this.acth = 0.1;
		this.cortisol = 0.1;
		return this;

	}

	/**
	 * @param {number} dt - Minutes.
	 * @param {number} stress - 0 or 1.
	 */
	step( dt, stress ) {

		const feedback = 1 / ( 1 + 2.5 * this.cortisol );
		this.crh += ( ( 0.1 + stress ) * feedback - this.crh ) * dt / 4;
		this.acth += ( this.crh * feedback - this.acth ) * dt / 8;
		this.cortisol += ( this.acth - this.cortisol ) * dt / 16;

	}

}

/** Runs the hormones through `minutes`, with a stress lasting `length` minutes from the start, each half minute. */
export function hormones( length, minutes = 120 ) {

	const h = new Hormones(), out = [];
	for ( let i = 0; i < 1200; i ++ ) h.step( 0.05, 0 ); // settle at rest first
	for ( let t = 0; t <= minutes; t += 0.05 ) {

		h.step( 0.05, t < length ? 1 : 0 );
		if ( Math.round( t * 20 ) % 10 === 0 ) out.push( { crh: h.crh, acth: h.acth, cortisol: h.cortisol } );

	}

	return out;

}

// --- shapes -----------------------------------------------------------------------------------

/**
 * Divides the measured amygdalae into the regions their nuclei fill, triangle by triangle, by where each triangle lies in its own
 * amygdala: the lateral nucleus along the lateral and upper side, the basal nucleus below and inside it, the central nucleus at the
 * upper inner end, and the rest (the accessory basal, medial and cortical nuclei) along the inner surface. The proportions follow
 * Schumann and Amaral (2005), in whose human amygdalae the lateral nucleus is the largest, then the basal, with the central small, and
 * the placement is an approximation drawn onto this brain, not measured in it.
 *
 * @param {BufferGeometry} g - Both amygdalae.
 * @return {Object<string, BufferGeometry>} lateral, basal, central, rest.
 */
export function nuclei( measured ) {

	const g = subdivide( subdivide( measured ) ), p = g.attributes.position, index = g.index.array, sides = [[], []];
	for ( let i = 0; i < index.length; i += 3 ) sides[ p.getX( index[ i ] ) > 0 ? 0 : 1 ].push( i );
	const parts = { lateral: [], basal: [], central: [], rest: [] }, c = new Vector3(), lo = new Vector3(), hi = new Vector3();
	for ( const list of sides ) {

		lo.set( Infinity, Infinity, Infinity );
		hi.set( - Infinity, - Infinity, - Infinity );
		for ( const i of list ) for ( let k = 0; k < 3; k ++ ) {

			c.fromBufferAttribute( p, index[ i + k ] );
			c.x = Math.abs( c.x );
			lo.min( c );
			hi.max( c );

		}

		for ( const i of list ) {

			c.set( 0, 0, 0 );
			for ( let k = 0; k < 3; k ++ ) c.add( new Vector3().fromBufferAttribute( p, index[ i + k ] ) );
			c.divideScalar( 3 );
			const out = ( Math.abs( c.x ) - lo.x ) / ( hi.x - lo.x ), up = ( c.y - lo.y ) / ( hi.y - lo.y ), back = ( hi.z - c.z ) / ( hi.z - lo.z );
			const key = out < 0.38 && up > 0.55 && back > 0.35 ? 'central' : out > 0.5 && up > 0.32 ? 'lateral' : up <= 0.5 && out > 0.28 ? 'basal' : 'rest';
			parts[ key ].push( index[ i ], index[ i + 1 ], index[ i + 2 ] );

		}

	}

	const out = {};
	for ( const key of Object.keys( parts ) ) {

		const piece = new BufferGeometry();
		piece.setAttribute( 'position', p );
		piece.setAttribute( 'normal', g.attributes.normal );
		piece.computeBoundingBox();
		piece.setIndex( new BufferAttribute( new Uint32Array( parts[ key ] ), 1 ) );
		out[ key ] = piece;

	}

	return out;

}

/**
 * Splits every triangle of an indexed surface into four at the middles of its edges and then moves each point a little towards the
 * middle of its neighbours, which keeps the measured shape while giving finer triangles for colouring it.
 *
 * @param {BufferGeometry} g
 * @return {BufferGeometry}
 */
export function subdivide( g ) {

	const p = g.attributes.position, index = g.index.array, pts = [], mids = new Map(), out = [];
	for ( let i = 0; i < p.count; i ++ ) pts.push( new Vector3().fromBufferAttribute( p, i ) );
	const mid = ( a, b ) => {

		const key = a < b ? a * 1e6 + b : b * 1e6 + a;
		if ( ! mids.has( key ) ) {

			mids.set( key, pts.length );
			pts.push( pts[ a ].clone().add( pts[ b ] ).multiplyScalar( 0.5 ) );

		}

		return mids.get( key );

	};

	for ( let i = 0; i < index.length; i += 3 ) {

		const a = index[ i ], b = index[ i + 1 ], c = index[ i + 2 ], ab = mid( a, b ), bc = mid( b, c ), ca = mid( c, a );
		out.push( a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca );

	}

	const sum = pts.map( () => new Vector3() ), count = new Uint16Array( pts.length );
	for ( let i = 0; i < out.length; i += 3 ) for ( let k = 0; k < 3; k ++ ) {

		const a = out[ i + k ], b = out[ i + ( k + 1 ) % 3 ];
		sum[ a ].add( pts[ b ] );
		count[ a ] ++;

	}

	const position = new Float32Array( pts.length * 3 );
	pts.forEach( ( q, i ) => {

		const r = q.clone().lerp( sum[ i ].divideScalar( Math.max( 1, count[ i ] ) ), 0.35 );
		position.set( [ r.x, r.y, r.z ], i * 3 );

	} );
	const h = new BufferGeometry();
	h.setAttribute( 'position', new BufferAttribute( position, 3 ) );
	h.setIndex( new BufferAttribute( new Uint32Array( out ), 1 ) );
	h.computeVertexNormals();
	return h;

}

/** The middle of the triangles of a piece made by `nuclei` that lie on one side, x > 0 for the left. */
export function middleOf( piece, left = true ) {

	const p = piece.attributes.position, index = piece.index.array, c = new Vector3(), sum = new Vector3();
	let n = 0;
	for ( let i = 0; i < index.length; i ++ ) {

		c.fromBufferAttribute( p, index[ i ] );
		if ( ( c.x > 0 ) === left ) {

			sum.add( c );
			n ++;

		}

	}

	return n ? sum.divideScalar( n ) : sum;

}

/**
 * A copy of a closed surface pushed out along its normals, which is how the periaqueductal grey is drawn here: as a shell `by`
 * millimetres thick around the measured cerebral aqueduct, which is roughly how far the grey matter reaches around it.
 */
export function inflate( g, by ) {

	const out = g.clone(), p = out.attributes.position, n = out.attributes.normal;
	for ( let i = 0; i < p.count; i ++ ) p.setXYZ( i, p.getX( i ) + n.getX( i ) * by, p.getY( i ) + n.getY( i ) * by, p.getZ( i ) + n.getZ( i ) * by );
	out.computeVertexNormals();
	return out;

}

/** The middle of the points of a geometry that lie between two heights. */
export function slice( g, low, high ) {

	const p = g.attributes.position, sum = new Vector3();
	let n = 0;
	for ( let i = 0; i < p.count; i ++ ) if ( p.getY( i ) >= low && p.getY( i ) < high ) {

		sum.x += p.getX( i );
		sum.y += p.getY( i );
		sum.z += p.getZ( i );
		n ++;

	}

	return n ? sum.divideScalar( n ) : null;

}

/**
 * The line of the spinal canal, found from the vertebrae: in each band of height, the middle of the bone, moved back by the
 * distance from the middle of a vertebra to its canal.
 */
export function canal( spine, back = 14 ) {

	const box = spine.boundingBox, out = [];
	for ( let y = box.max.y - 6; y > box.min.y + 6; y -= 24 ) {

		const c = slice( spine, y - 10, y + 10 );
		if ( c ) out.push( new Vector3( 0, c.y, c.z - back ) );

	}

	return out;

}

/** A smooth curve through points, with each stretch bowed a little away from the straight line so that paths do not overlap. */
export function road( points, bow = 0 ) {

	const pts = [];
	for ( let i = 0; i < points.length - 1; i ++ ) {

		const a = new Vector3( ...points[ i ] ), b = new Vector3( ...points[ i + 1 ] );
		pts.push( a );
		if ( bow ) pts.push( a.clone().lerp( b, 0.5 ).add( new Vector3( 0, bow, 0 ) ) );

	}

	pts.push( new Vector3( ...points[ points.length - 1 ] ) );
	return new CatmullRomCurve3( pts, false, 'centripetal' );

}
