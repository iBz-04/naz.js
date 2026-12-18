// The synapse in its measured sizes, in nanometres, and the models that run in it: calcium letting vesicles go, glutamate wandering
// across the cleft, the two kinds of receptor that catch it, and the rule by which the timing of spikes changes a synapse.
// The sizes are those of a spine synapse in the hippocampus as electron microscopy has measured it, and every number is listed with
// its source in brain-facts.md.
import { Group, Matrix4, Quaternion, Vector3 } from 'naz.js';
import { inkedInstances, inkedMesh, parts, sculpt } from 'naz.js/explain';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { seeded } from './plots.js';

const TAU = Math.PI * 2;

/** Sizes in nanometres. */
export const SIZE = {
	cleft: 20, // the gap between the two cells
	vesicle: 40, // across one vesicle
	vesicles: 200, // in one bouton
	docked: 10, // of them touching the membrane at the active zone, ready to go
	bouton: 800, // across the swelling of the axon
	axon: 120, // across the axon on either side of it
	psd: 330, // across the postsynaptic density, and the active zone facing it
	head: 600, // across the head of the spine
	neck: 150, // across its neck
	neckLength: 500,
	dendrite: 800 // across the dendrite the spine grows from
};

/** Where things are: the cleft is centred on y = 0, the bouton above it and the spine below. */
const TOP = SIZE.cleft / 2, FLAT = SIZE.psd / 2;
const BOUTON_R = SIZE.bouton / 2, BOUTON_Y = TOP + BOUTON_R - FLAT * FLAT / ( 2 * BOUTON_R );
const HEAD_R = SIZE.head / 2, HEAD_Y = - TOP - HEAD_R + FLAT * FLAT / ( 2 * HEAD_R );
const NECK_TOP = HEAD_Y - Math.sqrt( HEAD_R * HEAD_R - ( SIZE.neck / 2 ) ** 2 );
const DENDRITE_R = SIZE.dendrite / 2, DENDRITE_Y = NECK_TOP - SIZE.neckLength - DENDRITE_R;
export const PLACES = { top: TOP, boutonY: BOUTON_Y, headY: HEAD_Y, neckTop: NECK_TOP, dendriteY: DENDRITE_Y, flat: FLAT };

export const COLORS = { axon: '#BCD0E6', spine: '#EBCFC4', vesicle: '#F2DE9C', mito: '#D9A79A', psd: '#6E6080', dense: '#5D6C86', ampa: '#4A90D6', nmda: '#D97AA5', calcium: '#2BB3A3', membrane: '#EADBC8' };

/** A gentle unevenness, so that living membranes do not look turned on a lathe. */
const wobble = ( a, t, seed ) => 1 + 0.035 * Math.sin( 2 * a + seed + t * 2.1 ) + 0.025 * Math.sin( 3 * a - seed * 1.7 + t * 3.3 ) + 0.02 * Math.sin( 5 * a + t * 5.1 + seed );

/** How thick the membranes are drawn, nm: about twice a real membrane's 5 nm, so that they show at the size of a whole synapse. */
export const MEMBRANE = 10;

/** Turns a closed surface inside out, so that merged inside another it leaves a hollow in it. */
export function flip( g ) {

	const p = g.attributes.position.array, n = g.attributes.normal ? g.attributes.normal.array : null;
	for ( let i = 0; i < p.length; i += 9 ) for ( let k = 0; k < 3; k ++ ) {

		const a = p[ i + 3 + k ];
		p[ i + 3 + k ] = p[ i + 6 + k ];
		p[ i + 6 + k ] = a;
		if ( n ) {

			const b = n[ i + 3 + k ];
			n[ i + 3 + k ] = n[ i + 6 + k ];
			n[ i + 6 + k ] = b;

		}

	}

	if ( n ) for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}

/** Two nested closed surfaces as one solid with a hollow inside: a membrane around the inside of a cell. */
function shell( outer, inner ) {

	const g = mergeGeometries( [ outer, flip( inner ) ] );
	g.userData.creased = true;
	return g;

}

/**
 * The swelling of an axon where it makes a synapse, flattened where it faces the spine across the cleft, as a membrane around a
 * hollow inside.
 *
 * @param {number} [half=1300] - How far the axon runs on either side, nm.
 */
export function boutonGeometry( half = 1300 ) {

	const surface = ( inset ) => {

		const rings = [], around = 64, along = 110;
		for ( let i = 0; i <= along; i ++ ) {

			const x = - half + 2 * half * i / along, swell = Math.exp( - Math.pow( x / 420, 4 ) ), r = SIZE.axon / 2 + ( BOUTON_R - SIZE.axon / 2 ) * swell;
			const ring = [];
			for ( let j = 0; j < around; j ++ ) {

				const a = j / around * TAU, k = r * ( swell > 0.05 ? wobble( a, x / 600, 1.3 ) : 1 ) - inset;
				ring.push( [ x, Math.max( TOP + inset, BOUTON_Y - k * Math.cos( a ) ), - k * Math.sin( a ) ] );

			}

			rings.push( ring );

		}

		return sculpt.loft( rings, { crease: 70 } );

	};

	return shell( surface( 0 ), surface( MEMBRANE ) );

}

/** The outline of a spine from where it leaves the dendrite up to the flat top that faces the bouton. */
function spineOutline( { head = SIZE.head, neck = SIZE.neck, flat = FLAT } = {} ) {

	const R = head / 2, top = - TOP, cy = top - R + flat * flat / ( 2 * R ), rn = neck / 2, neckTop = cy - Math.sqrt( Math.max( 1, R * R - rn * rn ) );
	const base = DENDRITE_Y + DENDRITE_R, p = [[ rn * 1.7, base - MEMBRANE - 4 ], [ rn * 1.7, base ], [ rn * 1.25, base + 35 ], [ rn * 1.05, base + 90 ]];
	for ( let i = 1; i <= 6; i ++ ) p.push( [ rn * ( 1 - 0.06 * Math.sin( i / 6 * Math.PI ) ), base + 90 + ( neckTop - base - 90 ) * i / 6 ] );
	const a0 = Math.asin( Math.min( 1, rn / R ) ), a1 = Math.asin( Math.min( 1, flat / R ) );
	// round the head from the neck past its widest to the edge of the flat top
	for ( let i = 1; i <= 26; i ++ ) {

		const a = a0 + ( Math.PI - a1 - a0 ) * i / 26;
		p.push( [ R * Math.sin( a ), cy - R * Math.cos( a ) ] );

	}

	for ( let i = 1; i <= 4; i ++ ) p.push( [ flat * ( 1 - i / 4 ), top ] );
	return p;

}

/**
 * A spine as a membrane: head, neck and the flare at its foot, open at the bottom where it joins the inside of the dendrite.
 *
 * @param {Object} [o] - `head`, `neck` and `flat` in nm; the neck reaches down to the dendrite.
 */
export function spineGeometry( o ) {

	const outer = spineOutline( o ), inner = [];
	// the inner wall, a membrane's thickness inside the outer one
	for ( let i = outer.length - 1; i >= 0; i -- ) {

		const a = outer[ Math.max( 0, i - 1 ) ], b = outer[ Math.min( outer.length - 1, i + 1 ) ], tx = b[ 0 ] - a[ 0 ], ty = b[ 1 ] - a[ 1 ], l = Math.hypot( tx, ty ) || 1;
		inner.push( [ Math.max( 0, outer[ i ][ 0 ] - ty / l * MEMBRANE ), outer[ i ][ 1 ] + tx / l * MEMBRANE ] );

	}

	inner[ 0 ][ 0 ] = 0;
	inner[ 0 ][ 1 ] = - TOP - MEMBRANE;
	inner[ inner.length - 1 ][ 1 ] = outer[ 0 ][ 1 ];
	return parts.revolve( [ ...outer, ...inner ], 56 );

}

/** A length of dendrite along x as a membrane, with a hole in its top where the spine opens into it. */
export function dendriteGeometry( half = 1300, hole = SIZE.neck * 0.85 ) {

	const pts = [];
	for ( let i = 0; i <= 40; i ++ ) pts.push( [ - half + 2 * half * i / 40, DENDRITE_Y, 0 ] );
	const tube = ( r ) => sculpt.sweep( pts, ( t ) => r * ( 1 + 0.04 * Math.sin( t * 9 ) ), { around: 72, crease: 70 } );
	const g = shell( tube( DENDRITE_R ), tube( DENDRITE_R - MEMBRANE ) ), p = g.attributes.position.array, n = g.attributes.normal.array, keepP = [], keepN = [];
	for ( let i = 0; i < p.length; i += 9 ) {

		const x = ( p[ i ] + p[ i + 3 ] + p[ i + 6 ] ) / 3, y = ( p[ i + 1 ] + p[ i + 4 ] + p[ i + 7 ] ) / 3, z = ( p[ i + 2 ] + p[ i + 5 ] + p[ i + 8 ] ) / 3;
		if ( y > DENDRITE_Y && x * x + z * z < hole * hole ) continue;
		for ( let k = 0; k < 9; k ++ ) {

			keepP.push( p[ i + k ] );
			keepN.push( n[ i + k ] );

		}

	}

	g.setAttribute( 'position', new g.attributes.position.constructor( new Float32Array( keepP ), 3 ) );
	g.setAttribute( 'normal', new g.attributes.normal.constructor( new Float32Array( keepN ), 3 ) );
	return g;

}

/** The spine and the dendrite it grows from, as one membrane. */
export function postsynapticGeometry( half = 1300, o = {} ) {

	const g = mergeGeometries( [ dendriteGeometry( half, ( o.neck || SIZE.neck ) * 0.85 ), spineGeometry( o ) ] );
	g.userData.creased = true;
	return g;

}

/** A mitochondrion: a capsule with the folds of its inner membrane across it. */
export function mitochondrionGeometry( length = 620, radius = 115 ) {

	const capsule = ( r ) => sculpt.sweep( [[ - length / 2 + radius, 0, 0 ], [ length / 2 - radius, 0, 0 ]], r, { around: 32, startRound: true, endRound: true } );
	const outer = shell( capsule( radius ), capsule( radius - 9 ) );
	const folds = [];
	for ( let i = 0; i < 6; i ++ ) {

		const x = - length / 2 + radius * 0.8 + i * ( length - radius * 1.6 ) / 5;
		folds.push( sculpt.rod( [ x - 6, 0, 0 ], [ x + 6, 0, 0 ], radius * 0.8, 24 ) );

	}

	return { shell: outer, folds: parts.assemble( folds ) };

}

/** A sphere of radius r. */
export function ballGeometry( r, segments = 14 ) {

	const profile = [];
	for ( let i = 0; i <= segments; i ++ ) {

		const a = i / segments * Math.PI;
		profile.push( [ r * Math.sin( a ), - r * Math.cos( a ) ] );

	}

	return parts.revolve( profile, segments * 2 );

}

/**
 * A glutamate receptor, about 18 nm tall, built along +y from its foot in the membrane: four subunits whose parts sit in the layers
 * the crystal structure of the AMPA receptor shows (Sobolevsky and others, 2009), a ring of helices across the membrane, the
 * clamshells that catch glutamate above it and the outer domains, splayed in pairs, at the top.
 */
export function receptorGeometry() {

	const pieces = [ parts.revolve( [[ 0, - 4.5 ], [ 4.2, - 4.5 ], [ 4.5, 0 ], [ 3.6, 1.2 ], [ 0, 1.2 ]], 24 ) ];
	for ( let k = 0; k < 4; k ++ ) {

		const sx = k % 2 ? 1 : - 1, sz = k < 2 ? 1 : - 1;
		const clam = [ sx * 2.9, 6.2, sz * 2.3 ], outer = [ sx * 4.6, 12.6, sz * ( 2.1 + ( k % 2 ) * 0.6 ) ];
		pieces.push( ballGeometry( 2.6, 8 ).translate( ...clam ), ballGeometry( 2.8, 8 ).translate( ...outer ) );
		pieces.push( sculpt.rod( [ sx * 2.2, 1, sz * 1.8 ], clam, 0.9, 6 ), sculpt.rod( clam, outer, 0.9, 6 ) );

	}

	return mergeGeometries( pieces.map( ( g ) => g.index ? g.toNonIndexed() : g ) );

}

/**
 * Places for the vesicles in a bouton: a few docked at the active zone and the rest packed above it, thinning out upwards, none
 * closer to another than their own width, and none inside the mitochondrion.
 *
 * @return {{docked: Array<Array<number>>, pool: Array<Array<number>>}}
 */
export function vesiclePlaces( mito ) {

	const random = seeded( 31 ), r = SIZE.vesicle / 2, docked = [], pool = [], all = [];
	const far = ( p, d ) => all.every( ( q ) => ( p[ 0 ] - q[ 0 ] ) ** 2 + ( p[ 1 ] - q[ 1 ] ) ** 2 + ( p[ 2 ] - q[ 2 ] ) ** 2 > d * d );
	for ( let tries = 0; docked.length < SIZE.docked && tries < 4000; tries ++ ) {

		const a = random() * TAU, d = Math.sqrt( random() ) * ( FLAT - 30 ), p = [ Math.cos( a ) * d, TOP + r + 1, Math.sin( a ) * d ];
		if ( far( p, 2 * r + 6 ) ) {

			docked.push( p );
			all.push( p );

		}

	}

	for ( let tries = 0; pool.length < SIZE.vesicles - SIZE.docked && tries < 60000; tries ++ ) {

		const p = [ ( random() - 0.5 ) * 760, TOP + r + 8 + random() * 640, ( random() - 0.5 ) * 640 ];
		const reach = BOUTON_R * wobble( 0, 0, 1.3 ) * Math.exp( - Math.pow( p[ 0 ] / 420, 4 ) ) - r - 22;
		if ( Math.hypot( p[ 1 ] - BOUTON_Y, p[ 2 ] ) > reach || p[ 1 ] < TOP + r + 4 ) continue;
		if ( random() > Math.exp( - ( p[ 1 ] - TOP ) / 260 ) ) continue;
		if ( Math.hypot( ( Math.max( 0, Math.abs( p[ 0 ] - mito.x ) - mito.half ) ), p[ 1 ] - mito.y, p[ 2 ] - mito.z ) < mito.r + r + 8 ) continue;
		if ( far( p, 2 * r + 2 ) ) {

			pool.push( p );
			all.push( p );

		}

	}

	return { docked, pool };

}

const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3();

/** Sets copy i of an instanced mesh to a place and a size. */
export function put( mesh, i, x, y, z, sx = 1, sy = sx, sz = sx ) {

	mesh.setMatrixAt( i, _m.compose( _p.set( x, y, z ), _q.identity(), _s.set( sx, sy, sz ) ) );

}

/**
 * A whole synapse: the bouton with its vesicles, mitochondrion and active zone above, and the spine with its density and receptors
 * below, on a length of dendrite. All of it in nanometres in `root`.
 *
 * @param {Object} [o]
 * @param {Array<Plane>} [o.clip] - Planes the vesicles are cut by; the solid parts are cut by giving them to a `Section`.
 * @param {number} [o.half=1300] - How far the axon and the dendrite run on either side, nm.
 * @return {Object}
 */
export function synapseModel( { clip = null, half = 1300 } = {} ) {

	const root = new Group(), ink = ( g, color, extra ) => inkedMesh( g, Object.assign( { color, cap: 'none', threshold: 70, width: 1 }, extra ) );
	const bouton = ink( boutonGeometry( half ), COLORS.axon );
	const spine = ink( postsynapticGeometry( half ), COLORS.spine ), dendrite = spine;
	const mitoAt = { x: 60, y: BOUTON_Y + 150, z: - 90, half: 310 - 115, r: 115 };
	const m = mitochondrionGeometry();
	const mito = ink( m.shell.translate( mitoAt.x, mitoAt.y, mitoAt.z ), COLORS.mito );
	const folds = ink( m.folds.translate( mitoAt.x, mitoAt.y, mitoAt.z ), '#C48C80' );
	const psd = ink( parts.revolve( [[ 0, - TOP - 48 ], [ FLAT - 25, - TOP - 46 ], [ FLAT, - TOP - 32 ], [ FLAT - 2, - TOP - 3 ], [ 0, - TOP - 3 ]], 48 ), COLORS.psd );
	// the dense projections of the active zone, between the docked vesicles
	const cones = [];
	for ( let i = 0; i < 7; i ++ ) {

		const a = i / 7 * TAU + 0.3, d = i === 0 ? 0 : 95;
		cones.push( parts.revolve( [[ 0, 0 ], [ 22, 0 ], [ 9, 45 ], [ 0, 48 ]], 12 ).translate( Math.cos( a ) * d, TOP + 2, Math.sin( a ) * d ) );

	}

	const dense = ink( parts.assemble( cones ), COLORS.dense );
	const places = vesiclePlaces( mitoAt );
	const ball = ballGeometry( SIZE.vesicle / 2 );
	const pool = inkedInstances( ball, places.pool.length, { color: COLORS.vesicle, width: 0.8, threshold: 80 } );
	const docked = inkedInstances( ball.clone(), places.docked.length, { color: '#F0C35A', width: 0.8, threshold: 80 } );
	places.pool.forEach( ( p, i ) => put( pool, i, ...p ) );
	places.docked.forEach( ( p, i ) => put( docked, i, ...p ) );
	pool.updateInk();
	docked.updateInk();
	if ( clip ) for ( const mesh of [ pool, docked ] ) mesh.traverse( ( o ) => {

		if ( o.material ) {

			o.material.clippingPlanes = clip;
			o.material.clipping = true;

		}

	} );

	root.add( bouton, spine, mito, folds, psd, dense, pool, docked );
	const solids = [[ bouton, 45 ], [ spine, - 45 ], [ mito, 30 ], [ folds, - 30 ], [ psd, 60 ], [ dense, - 60 ]];
	return { root, bouton, spine, dendrite, mito, folds, psd, dense, pool, docked, places, mitoAt, solids };

}

// --- release ----------------------------------------------------------------------------

/**
 * The chance that one docked vesicle fuses when a spike arrives, for calcium outside the cell in millimolar. It rises as the fourth
 * power of calcium where calcium is scarce, as Dodge and Rahamimoff (1967) found, because four calcium ions must bind to let a vesicle
 * go, and levels off where it is plentiful; the constants are this article's fit to a synapse that releases at least one vesicle about
 * once in three spikes at the usual 2 mM.
 */
export const fusion = ( ca ) => 0.25 * ca ** 4 / ( ca ** 4 + 2.83 ** 4 );

/** The chance that a spike releases at least one of `docked` vesicles. */
export const release = ( ca, docked = SIZE.docked ) => 1 - ( 1 - fusion( ca ) ) ** docked;

// --- glutamate in the cleft ----------------------------------------------------------------

/** How fast glutamate spreads in the cleft, nm² per microsecond (0.33 µm² per millisecond, Nielsen and others, 2004). */
export const DIFFUSION = 330;

/** Molecules of glutamate in one vesicle (about 4,000; Clements, 1996, and others). */
export const PER_VESICLE = 4000;

/**
 * Glutamate let out of a vesicle and the receptors it can reach, run one molecule at a time. The cleft is a flat disc 20 nm high,
 * so each molecule wanders in the plane and leaves for good once it is past the cleft's edge, where transporters take it up.
 * Receptors catch it at the rates of the kinetic schemes, using the concentration around each of them.
 */
export class Cleft {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.ampa=40] - AMPA receptors in the density.
	 * @param {number} [o.nmda=20]
	 * @param {number} [o.edge=400] - Radius of the cleft, nm.
	 */
	constructor( { ampa = 40, nmda = 20, edge = 400, molecules = PER_VESICLE } = {} ) {

		const random = this.random = seeded( 17 );
		this.edge = edge;
		this.n = molecules;
		this.x = new Float32Array( molecules );
		this.z = new Float32Array( molecules );
		this.y = new Float32Array( molecules );
		this.alive = new Uint8Array( molecules );
		this.receptors = [];
		const kinds = [ ...Array( ampa ).fill( 'ampa' ), ...Array( nmda ).fill( 'nmda' ) ];
		for ( const kind of kinds ) {

			let x, z, tries = 0;
			do {

				const a = random() * TAU, d = Math.sqrt( random() ) * ( FLAT - 12 );
				x = Math.cos( a ) * d;
				z = Math.sin( a ) * d;

			} while ( tries ++ < 200 && this.receptors.some( ( r ) => Math.hypot( r.x - x, r.z - z ) < 15 ) );

			this.receptors.push( { kind, x, z, bound: 0, open: false } );

		}

		this.t = 0;

	}

	/** A vesicle opens at a point of the presynaptic membrane, offset from the middle of the density by `offset` nm. */
	release( offset = 0 ) {

		for ( let i = 0; i < this.n; i ++ ) {

			// the pore of a fusing vesicle is only a few nanometres across, so the molecules start almost at one point
			this.x[ i ] = offset + ( this.random() - 0.5 ) * 6;
			this.z[ i ] = ( this.random() - 0.5 ) * 6;
			this.y[ i ] = TOP - this.random() * 2;
			this.alive[ i ] = 1;

		}

		for ( const r of this.receptors ) {

			r.bound = 0;
			r.open = false;

		}

		this.t = 0;
		this.offset = offset;

	}

	gauss() {

		let u = 0;
		while ( u === 0 ) u = this.random();
		return Math.sqrt( - 2 * Math.log( u ) ) * Math.cos( TAU * this.random() );

	}

	/**
	 * @param {number} dt - Microseconds.
	 */
	step( dt ) {

		const s = Math.sqrt( 2 * DIFFUSION * dt ), edge2 = this.edge * this.edge;
		let left = 0;
		for ( let i = 0; i < this.n; i ++ ) {

			if ( ! this.alive[ i ] ) continue;
			this.x[ i ] += s * this.gauss();
			this.z[ i ] += s * this.gauss();
			let y = this.y[ i ] + s * this.gauss();
			// reflected by the two membranes
			if ( y > TOP ) y = 2 * TOP - y;
			if ( y < - TOP ) y = - 2 * TOP - y;
			this.y[ i ] = Math.max( - TOP, Math.min( TOP, y ) );
			if ( this.x[ i ] * this.x[ i ] + this.z[ i ] * this.z[ i ] > edge2 ) this.alive[ i ] = 0;
			else left ++;

		}

		this.left = left;
		this.t += dt;
		// receptors: each sees the molecules within 25 nm of it, as a concentration
		const reach = 25, volume = Math.PI * reach * reach * SIZE.cleft * 1e-24, perMolecule = 1 / ( 6.022e23 * volume ) * 1000; // millimolar per molecule
		for ( const r of this.receptors ) {

			let count = 0;
			for ( let i = 0; i < this.n; i ++ ) if ( this.alive[ i ] && Math.abs( this.x[ i ] - r.x ) < reach && Math.abs( this.z[ i ] - r.z ) < reach && ( this.x[ i ] - r.x ) ** 2 + ( this.z[ i ] - r.z ) ** 2 < reach * reach ) count ++;
			r.c = count * perMolecule;
			const k = RATES[ r.kind ], ms = dt / 1000;
			// two molecules must bind before the channel can open
			if ( r.bound < 2 && this.random() < k.on * r.c * ( 2 - r.bound ) * ms ) r.bound ++;
			if ( r.bound > 0 && this.random() < k.off * r.bound * ms ) r.bound --;
			if ( r.bound === 2 && ! r.open && this.random() < k.open * ms ) r.open = true;
			if ( r.open && ( r.bound < 2 || this.random() < k.close * ms ) ) r.open = false;

		}

	}

	/** The concentration at the middle of the release site, millimolar, from the molecules within 30 nm of it. */
	concentration( x = this.offset || 0, z = 0, reach = 30 ) {

		let count = 0;
		for ( let i = 0; i < this.n; i ++ ) if ( this.alive[ i ] && ( this.x[ i ] - x ) ** 2 + ( this.z[ i ] - z ) ** 2 < reach * reach ) count ++;
		return count / ( 6.022e23 * Math.PI * reach * reach * SIZE.cleft * 1e-24 ) * 1000;

	}

	opened( kind ) {

		let n = 0;
		for ( const r of this.receptors ) if ( r.kind === kind && r.open ) n ++;
		return n;

	}

}

/**
 * Rates of the receptors, per millimolar per millisecond for binding and per millisecond for the rest: AMPA receptors bind and let go
 * of glutamate fast and open and close within a millisecond or two, while NMDA receptors bind more tightly and hold on for tens of
 * milliseconds (after Jonas, Major and Sakmann, 1993, and Lester and Jahr, 1992, simplified to these few states).
 */
export const RATES = {
	ampa: { on: 10, off: 3, open: 8, close: 1.2 },
	nmda: { on: 5, off: 0.02, open: 0.15, close: 0.1 }
};

// --- the two receptors --------------------------------------------------------------------

/**
 * The share of NMDA receptors not plugged by magnesium at a voltage in millivolts, with 1 mM magnesium outside, as Jahr and Stevens
 * (1990) measured it.
 */
export const unblocked = ( v, mg = 1 ) => 1 / ( 1 + mg / 3.57 * Math.exp( - 0.062 * v ) );

/** The rise and fall of the two currents after one release, normalised to a peak of 1 (milliseconds). */
const shape = ( t, rise, fall ) => {

	if ( t <= 0 ) return 0;
	const tp = rise * fall / ( fall - rise ) * Math.log( fall / rise ), peak = Math.exp( - tp / fall ) - Math.exp( - tp / rise );
	return ( Math.exp( - t / fall ) - Math.exp( - t / rise ) ) / peak;

};

/** Conductances in nanosiemens of the receptors at one synapse after one release (assumed: 0.5 nS AMPA, 0.25 nS NMDA at peak). */
export const AMPA = { rise: 0.2, fall: 2, peak: 0.5 }, NMDA = { rise: 4, fall: 80, peak: 0.25 };

/** Current in picoamperes through each kind at a time after release and a voltage, inward negative. */
export function currents( t, v ) {

	const a = AMPA.peak * shape( t, AMPA.rise, AMPA.fall ) * ( v - 0 ), n = NMDA.peak * shape( t, NMDA.rise, NMDA.fall ) * unblocked( v ) * ( v - 0 );
	return { ampa: a, nmda: n };

}

// --- spike timing ---------------------------------------------------------------------------

/**
 * The change in a synapse's strength after 60 pairings of a spike before and after it, as a share of its strength, for the time
 * from the presynaptic spike to the postsynaptic one in milliseconds, from the curves Bi and Poo (2001) fitted to their 1998 data.
 */
export const STDP = { up: 0.777, tauUp: 16.8, down: - 0.273, tauDown: 33.7 };
export const stdpWindow = ( dt ) => dt > 0 ? STDP.up * Math.exp( - dt / STDP.tauUp ) : dt < 0 ? STDP.down * Math.exp( dt / STDP.tauDown ) : 0;

/** Hands planes to every material of an object, so that a cut takes it too. */
export function clipped( object, planes ) {

	if ( planes ) object.traverse( ( o ) => {

		if ( o.material ) {

			o.material.clippingPlanes = planes;
			o.material.clipping = true;

		}

	} );
	return object;

}

/**
 * Calcium channels in the membrane of the active zone, two beside each docked vesicle within a few tens of nanometres of it, the
 * tight coupling measured at fast synapses (Eggermann and others, 2012).
 *
 * @return {{mesh: InstancedMesh, places: Array<Array<number>>}}
 */
export function calciumChannels( docked, planes ) {

	const places = [];
	docked.forEach( ( p, i ) => {

		for ( const s of [ - 1, 1 ] ) {

			const a = i * 1.7 + ( s > 0 ? 0 : Math.PI );
			places.push( [ p[ 0 ] + Math.cos( a ) * 27, TOP, p[ 2 ] + Math.sin( a ) * 27 ] );

		}

	} );
	const g = parts.revolve( [[ 0, - 4 ], [ 5.5, - 4 ], [ 6, 3 ], [ 4.5, MEMBRANE + 4 ], [ 0, MEMBRANE + 4 ]], 16 );
	const mesh = inkedInstances( g, places.length, { color: COLORS.calcium, width: 0.8, threshold: 80 } );
	places.forEach( ( p, i ) => put( mesh, i, ...p ) );
	mesh.updateInk();
	return { mesh: clipped( mesh, planes ), places };

}

/**
 * The receptors of the density as two sets of copies, standing in the membrane at the top of the spine.
 *
 * @param {Array<{kind: string, x: number, z: number}>} list
 * @return {{ampa: InstancedMesh, nmda: InstancedMesh}}
 */
export function receptorMeshes( list, planes, scale = 1 ) {

	const g = receptorGeometry(), out = {};
	for ( const kind of [ 'ampa', 'nmda' ] ) {

		const mine = list.filter( ( r ) => r.kind === kind ), mesh = inkedInstances( g.clone(), Math.max( 1, mine.length ), { color: COLORS[ kind ], width: 0.7, threshold: 80 } );
		mine.forEach( ( r, i ) => {

			// upside down: the receptors stand on the spine and reach up into the cleft
			mesh.setMatrixAt( i, _m.compose( _p.set( r.x, - TOP - 1, r.z ), _q.identity(), _s.set( scale, scale, scale ) ) );

		} );
		mesh.count = mine.length;
		mesh.updateInk();
		out[ kind ] = clipped( mesh, planes );

	}

	return out;

}

/** A flat slab of membrane, w by d nm and `MEMBRANE` / 2 thick about y = 0, for close views of receptors. */
export function membraneGeometry( w, d, h = 5 ) {

	const rings = [];
	for ( const y of [ - h / 2, h / 2 ] ) rings.push( [[ - w / 2, y, - d / 2 ], [ - w / 2, y, d / 2 ], [ w / 2, y, d / 2 ], [ w / 2, y, - d / 2 ]] );
	return sculpt.loft( rings, { crease: 30 } );

}

/** A spine as a plain solid, for the many copies along a dendrite. */
export function spineSolidGeometry( o ) {

	const outline = spineOutline( o );
	return parts.revolve( [[ 0, outline[ 0 ][ 1 ] ], ...outline ], 20 );

}

/**
 * A length of dendrite in nanometres with spines along it, in sets of copies that can each have their own colour, and whose spines
 * can be grown or shrunk one by one to show the strength of their synapses.
 *
 * @param {Object} o
 * @param {Array<{count: number, color: string}>} o.sets - The spines, set by set.
 * @param {number} [o.length=20000]
 * @param {number} [o.seed=12]
 * @return {{root: Group, size: function(number, number, number):void, update: function():void, heads: Array<Array<number>>, length: number}}
 *     `size( set, i, k )` scales spine i of a set by k from where it stands; call `update()` once after a round of changes.
 */
export function dendriteBranch( { sets, length = 20000, seed = 12 } ) {

	const random = seeded( seed ), root = new Group(), R = 420, pts = [];
	for ( let i = 0; i <= 50; i ++ ) {

		const x = - length / 2 + length * i / 50;
		pts.push( [ x, Math.sin( x / 4200 ) * 380, Math.cos( x / 5100 ) * 200 ] );

	}

	const thick = ( u ) => R * ( 1.1 - 0.25 * u );
	root.add( inkedMesh( sculpt.sweep( pts, ( u ) => thick( u ) * ( 1 + 0.05 * Math.sin( u * 31 ) ), { around: 40, crease: 70, startRound: true, endRound: true } ), { color: COLORS.spine, cap: 'none', threshold: 70, width: 1 } ) );
	const at = ( u ) => {

		const k = Math.min( 49.999, u * 50 ), i = Math.floor( k ), w = k - i;
		return [ 0, 1, 2 ].map( ( c ) => pts[ i ][ c ] + ( pts[ i + 1 ][ c ] - pts[ i ][ c ] ) * w );

	};

	const geometry = spineSolidGeometry().translate( 0, - DENDRITE_Y, 0 ), total = sets.reduce( ( s, x ) => s + x.count, 0 ), slots = [];
	for ( let i = 0; i < total; i ++ ) slots.push( i );
	for ( let i = total - 1; i > 0; i -- ) {

		const j = Math.floor( random() * ( i + 1 ) );
		[ slots[ i ], slots[ j ] ] = [ slots[ j ], slots[ i ] ];

	}

	const meshes = [], places = [], heads = [];
	let next = 0;
	for ( const set of sets ) {

		const mesh = inkedInstances( geometry.clone(), set.count, { color: set.color, width: 0.7, threshold: 70 } ), mine = [], tops = [];
		for ( let i = 0; i < set.count; i ++ ) {

			const u = 0.03 + 0.94 * ( slots[ next ++ ] + random() * 0.8 ) / total, p = at( u ), angle = random() * TAU;
			mine.push( { p, angle, base: thick( u ) } );
			tops.push( [ 0, 0, 0 ] );

		}

		meshes.push( mesh );
		places.push( mine );
		heads.push( tops );
		root.add( mesh );

	}

	const m = new Matrix4(), r = new Matrix4(), s = new Matrix4(), lift = new Matrix4(), tip = new Vector3();
	const size = ( set, i, k ) => {

		const q = places[ set ][ i ];
		// grown from where it stands on the dendrite, so that its foot stays on the surface
		m.makeTranslation( q.p[ 0 ], q.p[ 1 ], q.p[ 2 ] ).multiply( r.makeRotationX( q.angle ) ).multiply( lift.makeTranslation( 0, q.base - DENDRITE_R * k, 0 ) ).multiply( s.makeScale( k, k, k ) );
		meshes[ set ].setMatrixAt( i, m );
		tip.set( 0, - TOP - DENDRITE_Y, 0 ).applyMatrix4( m );
		const h = heads[ set ][ i ];
		h[ 0 ] = tip.x;
		h[ 1 ] = tip.y;
		h[ 2 ] = tip.z;

	};

	sets.forEach( ( set, k ) => {

		for ( let i = 0; i < set.count; i ++ ) size( k, i, 1 );

	} );
	const update = () => {

		for ( const mesh of meshes ) mesh.updateInk();

	};

	update();
	return { root, size, update, heads, length };

}
