// Electricity spreading through a whole neuron: the cell's measured shape cut into short compartments, each a patch of membrane
// with Hodgkin and Huxley's channels or with a leak alone, joined to its neighbours by the resistance of the cytoplasm inside the
// branch, and solved together at every step with Hines's method for trees (1984), which is what NEURON does.
import { HH, gates } from './model.js';

/** What the article takes for a cortical neuron's membrane and cytoplasm, and where each value comes from. */
export const CABLE = {
	cm: 1, // µF/cm², the capacitance of any cell membrane (Gentet, Stuart and Clements, 2000, measured 0.9)
	Ra: 100, // Ω·cm, the resistance of the cytoplasm along a dendrite of a layer 5 pyramidal neuron (Stuart and Spruston, 1998)
	Rm: 20000, // Ω·cm², the resistance of the resting membrane of the same neurons (Stuart and Spruston, 1998, 15 to 40 thousand)
	rest: - 65 // mV
};

/** The channels in each part of the cell, in mS/cm²: the soma and axon fire, the apical dendrite carries a weaker share of channels. */
const ACTIVE = {
	1: { gNa: HH.gNa, gK: HH.gK }, // the soma
	2: { gNa: HH.gNa, gK: HH.gK }, // the axon
	3: null, // the basal dendrites, passive in this model
	4: { gNa: 18, gK: 5.4 } // the apical dendrite, about a seventh of the soma's density (an assumption after Stuart and Sakmann, 1994)
};

/**
 * A neuron's shape as NeuroMorpho gives it.
 */
export class Morphology {

	/**
	 * @param {ArrayBuffer} buffer - As packed by handoff-tools/brain/cell.mjs.
	 */
	constructor( buffer ) {

		const view = new DataView( buffer ), n = view.getUint32( 0, true );
		this.n = n;
		this.x = new Float32Array( n );
		this.y = new Float32Array( n );
		this.z = new Float32Array( n );
		this.r = new Float32Array( n );
		this.parent = new Int32Array( n );
		this.type = new Uint8Array( n );
		for ( let i = 0; i < n; i ++ ) {

			const o = 4 + i * 21;
			this.x[ i ] = view.getFloat32( o, true );
			this.y[ i ] = view.getFloat32( o + 4, true );
			this.z[ i ] = view.getFloat32( o + 8, true );
			this.r[ i ] = view.getFloat32( o + 12, true );
			this.parent[ i ] = view.getInt32( o + 16, true );
			this.type[ i ] = view.getUint8( o + 20 );

		}

		this.children = Array.from( { length: n }, () => [] );
		for ( let i = 0; i < n; i ++ ) if ( this.parent[ i ] >= 0 ) this.children[ this.parent[ i ] ].push( i );
		this.root = this.parent.indexOf( - 1 );
		this.somaRadius = Math.max( ...Array.from( this.r ).filter( ( _, i ) => this.type[ i ] === 1 ) );
		this.sections = this.findSections();

	}

	/** Distance between a point and its parent, µm. */
	length( i ) {

		const p = this.parent[ i ];
		return p < 0 ? 0 : Math.hypot( this.x[ i ] - this.x[ p ], this.y[ i ] - this.y[ p ], this.z[ i ] - this.z[ p ] );

	}

	/**
	 * The unbranched pieces of the tree, each a list of points starting at the point it grows from, outside the soma.
	 *
	 * @return {Array<{points: Array<number>, type: number}>}
	 */
	findSections() {

		const sections = [], starts = [];
		for ( let i = 0; i < this.n; i ++ ) if ( this.type[ i ] !== 1 && this.type[ this.parent[ i ] ] === 1 ) starts.push( [ this.root, i ] );
		while ( starts.length ) {

			const [ from, first ] = starts.pop(), points = [ from, first ];
			let at = first;
			while ( this.children[ at ].length === 1 ) {

				at = this.children[ at ][ 0 ];
				points.push( at );

			}

			for ( const c of this.children[ at ] ) starts.push( [ at, c ] );
			sections.push( { points, type: this.type[ first ] } );

		}

		return sections;

	}

}

let loading = null;

/** Loads the layer 5 pyramidal neuron once for the page. */
export function loadCell() {

	return loading || ( loading = fetch( new URL( './cells/l5.bin', import.meta.url ) ).then( ( r ) => r.arrayBuffer() ).then( ( b ) => new Morphology( b ) ) );

}

/**
 * The neuron cut into compartments no longer than `size` micrometres and solved as one circuit.
 */
export class Cable {

	/**
	 * @param {Morphology} cell
	 * @param {Object} [o]
	 * @param {number} [o.size=20] - Longest compartment, µm.
	 */
	constructor( cell, { size = 20 } = {} ) {

		this.cell = cell;
		const comps = [ { parent: - 1, type: 1, area: 4 * Math.PI * cell.somaRadius ** 2, rIn: 0, rOut: 0, points: [ cell.root ], length: 0 } ];
		const owner = new Int32Array( cell.n ).fill( 0 ), last = new Map(); // the compartment each point belongs to, and each section's end
		last.set( cell.root, 0 );
		const sections = [ ...cell.sections ].sort( ( a, b ) => this.depth( cell, a.points[ 0 ] ) - this.depth( cell, b.points[ 0 ] ) );
		const pending = [ ...sections ];
		// grow outwards from the soma so that a compartment's parent always comes before it, as the solver needs
		while ( pending.length ) {

			const k = pending.findIndex( ( s ) => last.has( s.points[ 0 ] ) ), s = pending.splice( k, 1 )[ 0 ];
			let parent = last.get( s.points[ 0 ] ), current = null;
			for ( let j = 1; j < s.points.length; j ++ ) {

				const i = s.points[ j ], l = cell.length( i ), r = ( cell.r[ i ] + cell.r[ cell.parent[ i ] === cell.root ? i : cell.parent[ i ] ] ) / 2;
				if ( ! current || current.length + l > size ) {

					current = { parent, type: s.type, area: 0, resist: 0, length: 0, points: [], pieces: [] };
					comps.push( current );
					parent = comps.length - 1;

				}

				current.length += l;
				current.area += 2 * Math.PI * r * l;
				current.pieces.push( [ l, r ] );
				current.points.push( i );
				owner[ i ] = comps.length - 1;

			}

			last.set( s.points[ s.points.length - 1 ], parent );

		}

		owner[ cell.root ] = 0;
		for ( let i = 0; i < cell.n; i ++ ) if ( cell.type[ i ] === 1 ) owner[ i ] = 0;
		this.owner = owner;
		this.n = comps.length;
		this.comps = comps;
		const n = this.n;
		this.parent = Int32Array.from( comps, ( c ) => c.parent );
		this.type = Uint8Array.from( comps, ( c ) => c.type );
		this.area = Float64Array.from( comps, ( c ) => Math.max( c.area, 1e-3 ) * 1e-8 ); // µm² to cm²
		// the resistance of the cytoplasm from each compartment's middle to its two ends, in kΩ
		const half = ( pieces, fromEnd ) => {

			let total = 0, left = pieces.reduce( ( s, p ) => s + p[ 0 ], 0 ) / 2;
			for ( const [ l, r ] of fromEnd ? [ ...pieces ].reverse() : pieces ) {

				const take = Math.min( l, left );
				total += CABLE.Ra * take * 1e-4 / ( Math.PI * ( r * 1e-4 ) ** 2 );
				left -= take;
				if ( left <= 0 ) break;

			}

			return total / 1000;

		};

		this.gAxial = new Float64Array( n ); // mS between each compartment and its parent
		for ( let i = 1; i < n; i ++ ) {

			const c = comps[ i ], p = comps[ c.parent ], R = half( c.pieces, false ) + ( c.parent === 0 ? 0 : half( p.pieces, true ) );
			this.gAxial[ i ] = 1 / Math.max( R, 1e-6 );

		}

		this.gNa = new Float64Array( n );
		this.gK = new Float64Array( n );
		this.gL = new Float64Array( n );
		this.EL = new Float64Array( n );
		for ( let i = 0; i < n; i ++ ) {

			const act = ACTIVE[ this.type[ i ] ];
			this.gNa[ i ] = act ? act.gNa : 0;
			this.gK[ i ] = act ? act.gK : 0;
			this.gL[ i ] = act ? HH.gL : 1000 / CABLE.Rm;
			this.EL[ i ] = act ? this.leakRest( act ) : CABLE.rest;

		}

		this.v = new Float64Array( n );
		this.m = new Float64Array( n );
		this.h = new Float64Array( n );
		this.k = new Float64Array( n );
		this.inject = new Float64Array( n ); // nA pushed into each compartment
		this.gSyn = new Float64Array( n ); // µS of open synapses
		this.d = new Float64Array( n );
		this.rhs = new Float64Array( n );
		this.time = 0;
		this.reset();

	}

	depth( cell, i ) {

		let d = 0;
		while ( cell.parent[ i ] >= 0 ) {

			i = cell.parent[ i ];
			d ++;

		}

		return d;

	}

	/** The leak's reversal that keeps a patch with these channels resting at -65 mV. */
	leakRest( act ) {

		const v = CABLE.rest, m = gates.am( v ) / ( gates.am( v ) + gates.bm( v ) ), h = gates.ah( v ) / ( gates.ah( v ) + gates.bh( v ) ), n = gates.an( v ) / ( gates.an( v ) + gates.bn( v ) );
		const iNa = act.gNa * m ** 3 * h * ( v - HH.ENa ), iK = act.gK * n ** 4 * ( v - HH.EK );
		return v + ( iNa + iK ) / HH.gL;

	}

	reset() {

		const v = CABLE.rest;
		this.v.fill( v );
		this.m.fill( gates.am( v ) / ( gates.am( v ) + gates.bm( v ) ) );
		this.h.fill( gates.ah( v ) / ( gates.ah( v ) + gates.bh( v ) ) );
		this.k.fill( gates.an( v ) / ( gates.an( v ) + gates.bn( v ) ) );
		this.inject.fill( 0 );
		this.gSyn.fill( 0 );
		this.time = 0;

	}

	/**
	 * Moves the whole cell on by dt milliseconds: the gates exactly for the voltage held over the step, then the voltages of all the
	 * compartments together by an implicit step, which stays stable however short the compartments are.
	 *
	 * @param {number} dt - Milliseconds.
	 */
	step( dt ) {

		const n = this.n, { v, m, h, k, d, rhs, parent, gAxial } = this;
		for ( let i = 0; i < n; i ++ ) {

			if ( this.gNa[ i ] === 0 ) continue;
			const u = v[ i ];
			let a = gates.am( u ), b = gates.bm( u );
			m[ i ] = a / ( a + b ) + ( m[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );
			a = gates.ah( u );
			b = gates.bh( u );
			h[ i ] = a / ( a + b ) + ( h[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );
			a = gates.an( u );
			b = gates.bn( u );
			k[ i ] = a / ( a + b ) + ( k[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );

		}

		for ( let i = 0; i < n; i ++ ) {

			// conductances in mS and the capacitance in µF of this compartment's whole membrane
			const A = this.area[ i ], C = CABLE.cm * A, gNa = this.gNa[ i ] * m[ i ] ** 3 * h[ i ] * A, gK = this.gK[ i ] * k[ i ] ** 4 * A, gL = this.gL[ i ] * A, gS = this.gSyn[ i ] * 1e-3;
			d[ i ] = C / dt + gNa + gK + gL + gS;
			rhs[ i ] = C / dt * v[ i ] + gNa * HH.ENa + gK * HH.EK + gL * this.EL[ i ] + this.inject[ i ] * 1e-3;

		}

		for ( let i = 1; i < n; i ++ ) {

			d[ i ] += gAxial[ i ];
			d[ parent[ i ] ] += gAxial[ i ];

		}

		// Hines: eliminate from the tips inwards, then solve back out from the soma
		for ( let i = n - 1; i > 0; i -- ) {

			const p = parent[ i ], f = - gAxial[ i ] / d[ i ];
			d[ p ] -= f * - gAxial[ i ];
			rhs[ p ] -= f * rhs[ i ];

		}

		v[ 0 ] = rhs[ 0 ] / d[ 0 ];
		for ( let i = 1; i < n; i ++ ) v[ i ] = ( rhs[ i ] + gAxial[ i ] * v[ parent[ i ] ] ) / d[ i ];
		this.time += dt;

	}

	/** The compartment nearest a point of the cell, µm. */
	nearest( x, y, z, type = 0 ) {

		let best = 0, dist = Infinity;
		const c = this.cell;
		for ( let i = 0; i < c.n; i ++ ) {

			if ( type && c.type[ i ] !== type ) continue;
			const e = ( c.x[ i ] - x ) ** 2 + ( c.y[ i ] - y ) ** 2 + ( c.z[ i ] - z ) ** 2;
			if ( e < dist ) {

				dist = e;
				best = i;

			}

		}

		return this.owner[ best ];

	}

	/** How far along the branches a compartment is from the soma, µm. */
	distance( i ) {

		let total = 0;
		while ( i > 0 ) {

			total += this.comps[ i ].length;
			i = this.parent[ i ];

		}

		return total;

	}

}

/**
 * A straight axon, bare or wrapped in myelin with nodes of Ranvier, used to race a spike along two kinds of fibre.
 */
export class Fibre {

	/**
	 * @param {Object} o
	 * @param {number} o.diameter - Of the axon, µm.
	 * @param {boolean} o.myelin
	 * @param {number} [o.length=6000] - µm.
	 */
	constructor( { diameter, myelin, length = 6000 } ) {

		const r = diameter / 2, comps = [];
		this.diameter = diameter;
		this.myelin = myelin;
		// a node of Ranvier is about 1 µm long, and the myelin between nodes about 100 times the fibre's diameter (Rushton, 1951)
		const internode = Math.max( 60, 100 * diameter ), node = 1;
		let x = 0;
		while ( x < length ) {

			if ( myelin ) {

				comps.push( { x, l: node, node: true } );
				x += node;
				const parts = 8;
				for ( let j = 0; j < parts && x < length; j ++ ) {

					comps.push( { x, l: internode / parts, node: false } );
					x += internode / parts;

				}

			} else {

				comps.push( { x, l: 10, node: true } );
				x += 10;

			}

		}

		const n = comps.length;
		this.n = n;
		this.comps = comps;
		this.x = Float64Array.from( comps, ( c ) => c.x + c.l / 2 );
		this.area = Float64Array.from( comps, ( c ) => 2 * Math.PI * r * c.l * 1e-8 );
		// myelin of many wrapped layers cuts the capacitance and leak between nodes about a hundredfold (an assumption for the model)
		this.cm = Float64Array.from( comps, ( c ) => c.node ? CABLE.cm : CABLE.cm / 100 );
		this.gNa = Float64Array.from( comps, ( c ) => c.node ? ( myelin ? 10 * HH.gNa : HH.gNa ) : 0 );
		this.gK = Float64Array.from( comps, ( c ) => c.node ? ( myelin ? 10 * HH.gK : HH.gK ) : 0 );
		this.gL = Float64Array.from( comps, ( c ) => c.node ? HH.gL : HH.gL / 100 );
		this.gAxial = new Float64Array( n );
		for ( let i = 1; i < n; i ++ ) {

			const R = CABLE.Ra * ( comps[ i - 1 ].l + comps[ i ].l ) / 2 * 1e-4 / ( Math.PI * ( r * 1e-4 ) ** 2 ) / 1000;
			this.gAxial[ i ] = 1 / R;

		}

		this.v = new Float64Array( n );
		this.m = new Float64Array( n );
		this.h = new Float64Array( n );
		this.k = new Float64Array( n );
		this.d = new Float64Array( n );
		this.rhs = new Float64Array( n );
		this.arrived = new Float64Array( n );
		this.reset();

	}

	reset() {

		const v = CABLE.rest;
		this.v.fill( v );
		this.m.fill( gates.am( v ) / ( gates.am( v ) + gates.bm( v ) ) );
		this.h.fill( gates.ah( v ) / ( gates.ah( v ) + gates.bh( v ) ) );
		this.k.fill( gates.an( v ) / ( gates.an( v ) + gates.bn( v ) ) );
		this.arrived.fill( - 1 );
		this.time = 0;
		this.EL = this.leakRest();

	}

	leakRest() {

		const v = CABLE.rest, m = this.m[ 0 ], h = this.h[ 0 ], n = this.k[ 0 ];
		return v + ( HH.gNa * m ** 3 * h * ( v - HH.ENa ) + HH.gK * n ** 4 * ( v - HH.EK ) ) / HH.gL;

	}

	/**
	 * @param {number} dt - Milliseconds.
	 * @param {number} kick - Current pushed into the first compartment, nA.
	 */
	step( dt, kick = 0 ) {

		const { n, v, m, h, k, d, rhs, gAxial } = this;
		for ( let i = 0; i < n; i ++ ) {

			if ( this.gNa[ i ] === 0 ) continue;
			const u = v[ i ];
			let a = gates.am( u ), b = gates.bm( u );
			m[ i ] = a / ( a + b ) + ( m[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );
			a = gates.ah( u );
			b = gates.bh( u );
			h[ i ] = a / ( a + b ) + ( h[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );
			a = gates.an( u );
			b = gates.bn( u );
			k[ i ] = a / ( a + b ) + ( k[ i ] - a / ( a + b ) ) * Math.exp( - dt * ( a + b ) );

		}

		for ( let i = 0; i < n; i ++ ) {

			const A = this.area[ i ], C = this.cm[ i ] * A, gNa = this.gNa[ i ] * m[ i ] ** 3 * h[ i ] * A, gK = this.gK[ i ] * k[ i ] ** 4 * A, gL = this.gL[ i ] * A;
			const EL = this.gNa[ i ] ? this.EL : CABLE.rest;
			d[ i ] = C / dt + gNa + gK + gL;
			rhs[ i ] = C / dt * v[ i ] + gNa * HH.ENa + gK * HH.EK + gL * EL + ( i === 0 ? kick * 1e-3 : 0 );

		}

		for ( let i = 1; i < n; i ++ ) {

			d[ i ] += gAxial[ i ];
			d[ i - 1 ] += gAxial[ i ];

		}

		for ( let i = n - 1; i > 0; i -- ) {

			const f = - gAxial[ i ] / d[ i ];
			d[ i - 1 ] -= f * - gAxial[ i ];
			rhs[ i - 1 ] -= f * rhs[ i ];

		}

		v[ 0 ] = rhs[ 0 ] / d[ 0 ];
		for ( let i = 1; i < n; i ++ ) v[ i ] = ( rhs[ i ] + gAxial[ i ] * v[ i - 1 ] ) / d[ i ];
		this.time += dt;
		for ( let i = 0; i < n; i ++ ) if ( this.arrived[ i ] < 0 && v[ i ] > 0 ) this.arrived[ i ] = this.time;

	}

	/** How fast the spike has run, m/s, from when it passed two points along the fibre, or 0 if it has not reached them. */
	speed() {

		const a = this.at( 0.25 ), b = this.at( 0.85 );
		if ( this.arrived[ a ] < 0 || this.arrived[ b ] < 0 ) return 0;
		return ( this.x[ b ] - this.x[ a ] ) / ( this.arrived[ b ] - this.arrived[ a ] ) / 1000; // µm/ms is mm/s

	}

	/** The compartment a share t of the way along, the nearest node on a myelinated fibre. */
	at( t ) {

		const goal = t * this.x[ this.n - 1 ];
		let best = 0;
		for ( let i = 0; i < this.n; i ++ ) if ( ( ! this.myelin || this.comps[ i ].node ) && Math.abs( this.x[ i ] - goal ) < Math.abs( this.x[ best ] - goal ) ) best = i;
		return best;

	}

}
