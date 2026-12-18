// The working models behind the brain article, written without any drawing so that they can be run and tested on their own:
// one neuron as Hodgkin and Huxley measured it, synapses that add up on a neuron, a ring of neurons that holds a place in mind,
// a network that recalls a whole memory from a piece of it, and the circuit that runs when something frightening is seen.

// --- one neuron ---------------------------------------------------------------------------

/**
 * The constants Hodgkin and Huxley measured on the giant axon of the squid at 6.3 degrees, in the modern convention in which the
 * inside rests at -65 millivolts: capacitance in microfarads per square centimetre, conductances in millisiemens per square
 * centimetre and the voltages at which each current stops, in millivolts.
 */
export const HH = { C: 1, gNa: 120, gK: 36, gL: 0.3, ENa: 50, EK: - 77, EL: - 54.387, rest: - 65 };

/** x / (1 - e^(-x/y)), which tends to y where x is 0. */
const rate = ( x, y ) => Math.abs( x ) < 1e-6 ? y : x / ( 1 - Math.exp( - x / y ) );

/** How fast each gate opens (alpha) and closes (beta), per millisecond, at a voltage in millivolts. */
export const gates = {
	am: ( v ) => 0.1 * rate( v + 40, 10 ),
	bm: ( v ) => 4 * Math.exp( - ( v + 65 ) / 18 ),
	ah: ( v ) => 0.07 * Math.exp( - ( v + 65 ) / 20 ),
	bh: ( v ) => 1 / ( 1 + Math.exp( - ( v + 35 ) / 10 ) ),
	an: ( v ) => 0.01 * rate( v + 55, 10 ),
	bn: ( v ) => 0.125 * Math.exp( - ( v + 65 ) / 80 )
};

/** Where a gate settles at a voltage if it is given time. */
const settle = ( a, b, v ) => a( v ) / ( a( v ) + b( v ) );

/**
 * A patch of membrane with Hodgkin and Huxley's three kinds of gate.
 */
export class Neuron {

	constructor() {

		this.reset();

	}

	reset( v = HH.rest ) {

		this.v = v;
		this.m = settle( gates.am, gates.bm, v );
		this.h = settle( gates.ah, gates.bh, v );
		this.n = settle( gates.an, gates.bn, v );
		this.iNa = this.iK = this.iL = 0;
		this.spiking = false;
		return this;

	}

	/**
	 * Moves the membrane on by `dt` milliseconds. The gates are stepped exactly for a voltage held over the step, which stays
	 * stable at the steps a figure takes, and the voltage after them.
	 *
	 * @param {number} dt - Milliseconds, at most about 0.05.
	 * @param {number} input - Current pushed in, microamperes per square centimetre.
	 * @param {number} [g=0] - Conductance of synapses that are open, millisiemens per square centimetre.
	 * @param {number} [E=0] - The voltage those synapses pull towards, millivolts.
	 * @return {boolean} Whether the neuron fired in this step, crossing 0 millivolts on the way up.
	 */
	step( dt, input, g = 0, E = 0 ) {

		const v = this.v;
		for ( const [ x, a, b ] of [[ 'm', gates.am, gates.bm ], [ 'h', gates.ah, gates.bh ], [ 'n', gates.an, gates.bn ]] ) {

			const al = a( v ), be = b( v ), inf = al / ( al + be ), tau = 1 / ( al + be );
			this[ x ] = inf + ( this[ x ] - inf ) * Math.exp( - dt / tau );

		}

		const gNa = HH.gNa * this.m ** 3 * this.h, gK = HH.gK * this.n ** 4;
		this.iNa = gNa * ( v - HH.ENa );
		this.iK = gK * ( v - HH.EK );
		this.iL = HH.gL * ( v - HH.EL );
		const iSyn = g * ( v - E );
		// the voltage relaxes towards the level all the conductances agree on, exactly for conductances held over the step
		const total = gNa + gK + HH.gL + g, target = ( gNa * HH.ENa + gK * HH.EK + HH.gL * HH.EL + g * E + input ) / total;
		this.v = target + ( v - target ) * Math.exp( - dt * total / HH.C );
		this.iSyn = iSyn;
		const fired = v < 0 && this.v >= 0;
		return fired;

	}

}

/**
 * Runs a neuron and records its voltage.
 *
 * @param {function(number):number} input - Current at a time in milliseconds.
 * @param {number} ms - How long.
 * @param {number} [dt=0.01]
 * @return {{t: Float32Array, v: Float32Array, spikes: Array<number>}}
 */
export function record( input, ms, dt = 0.01 ) {

	const n = Math.round( ms / dt ), cell = new Neuron(), t = new Float32Array( n ), v = new Float32Array( n ), spikes = [];
	for ( let i = 0; i < n; i ++ ) {

		t[ i ] = i * dt;
		if ( cell.step( dt, input( i * dt ) ) ) spikes.push( i * dt );
		v[ i ] = cell.v;

	}

	return { t, v, spikes };

}

// --- synapses ------------------------------------------------------------------------------

/**
 * Synapses onto one neuron, each opening when a spike arrives and closing again over a few milliseconds. The conductance follows
 * the rise and fall of the excitatory (AMPA) and inhibitory (GABA-A) receptors of cortex, given in milliseconds.
 */
export const SYNAPSE = { excite: { E: 0, rise: 0.5, fall: 3 }, inhibit: { E: - 80, rise: 0.5, fall: 8 } };

export class Synapses {

	/**
	 * @param {number} weight - Peak conductance of one synapse after one spike, millisiemens per square centimetre.
	 * @param {Object} kind - `SYNAPSE.excite` or `SYNAPSE.inhibit`.
	 */
	constructor( weight, kind ) {

		Object.assign( this, kind, { weight, a: 0, b: 0 } );
		const tp = this.rise * this.fall / ( this.fall - this.rise ) * Math.log( this.fall / this.rise );
		this.peak = 1 / ( Math.exp( - tp / this.fall ) - Math.exp( - tp / this.rise ) ); // so that one spike opens it to `weight`

	}

	spike( count = 1 ) {

		this.a += count;
		this.b += count;

	}

	step( dt ) {

		this.a *= Math.exp( - dt / this.fall );
		this.b *= Math.exp( - dt / this.rise );

	}

	/** Conductance now, millisiemens per square centimetre. */
	get g() {

		return this.weight * this.peak * Math.max( 0, this.a - this.b );

	}

}

// --- holding a place in mind ---------------------------------------------------------------

/**
 * Neurons in a ring, each preferring one direction on a screen, that excite the neighbours who prefer nearby directions and inhibit
 * the rest, which is the shape of the network that holds a remembered place in the prefrontal cortex in the model of Compte,
 * Brunel, Goldman-Rakic and Wang (2000), reduced here to firing rates.
 */
export class Ring {

	/**
	 * @param {number} [n=96] - Neurons.
	 */
	constructor( n = 96 ) {

		this.n = n;
		this.u = new Float32Array( n ); // input each neuron is driven by
		this.r = new Float32Array( n ); // its firing rate, spikes per second
		this.drive = new Float32Array( n );
		this.tau = 20; // milliseconds, how fast a neuron's rate follows its input
		this.slow = 100; // milliseconds, how long the excitation between neurons lasts (NMDA receptors), which steadies the hold
		this.s = new Float32Array( n );
		this.strength = 1; // of the excitation between neighbours, 1 as tuned
		this.noise = 1;
		this.seed = 7;

	}

	/** Neuron i's preferred direction, radians. */
	angle( i ) {

		return i / this.n * Math.PI * 2;

	}

	clear() {

		this.u.fill( 0 );
		this.r.fill( 0 );
		this.s.fill( 0 );

	}

	random() {

		// a small fixed generator, so that the same run gives the same drift
		this.seed = ( this.seed * 16807 ) % 2147483647;
		return this.seed / 2147483647;

	}

	/**
	 * A light at direction `at` (radians) seen by the neurons with `level` of input, or none when `level` is 0.
	 */
	cue( at, level ) {

		for ( let i = 0; i < this.n; i ++ ) this.drive[ i ] = level * Math.exp( 2.5 * ( Math.cos( this.angle( i ) - at ) - 1 ) );

	}

	/** The firing rate of a neuron that is given input u, spikes per second. */
	static fire( u ) {

		return 60 / ( 1 + Math.exp( - ( u - 10 ) / 2.4 ) );

	}

	/**
	 * Moves the network on.
	 *
	 * @param {number} dt - Milliseconds.
	 */
	step( dt ) {

		const n = this.n, J0 = - 1.6, J1 = 3.2 * this.strength, k = 2 * Math.PI / n;
		let c = 0, s = 0, total = 0;
		for ( let j = 0; j < n; j ++ ) {

			c += this.s[ j ] * Math.cos( j * k );
			s += this.s[ j ] * Math.sin( j * k );
			total += this.s[ j ];

		}

		c /= n;
		s /= n;
		total /= n;
		for ( let i = 0; i < n; i ++ ) {

			// the cosine-shaped connections reduce to the network's average and its first harmonic
			const a = i * k, recurrent = J0 * total + J1 * ( Math.cos( a ) * c + Math.sin( a ) * s ) * 2;
			const jitter = this.noise * ( this.random() + this.random() + this.random() - 1.5 ) * 2.2 * Math.sqrt( 20 / dt );
			this.u[ i ] += dt / this.tau * ( - this.u[ i ] + recurrent + this.drive[ i ] + 6 + jitter );
			this.r[ i ] = Ring.fire( this.u[ i ] );
			this.s[ i ] += dt / this.slow * ( - this.s[ i ] + this.r[ i ] / 6 );

		}

	}

	/** Where the activity is centred, radians, and how strong it is, the largest rate among the neurons. */
	read() {

		let c = 0, s = 0, top = 0;
		for ( let i = 0; i < this.n; i ++ ) {

			c += this.r[ i ] * Math.cos( this.angle( i ) );
			s += this.r[ i ] * Math.sin( this.angle( i ) );
			top = Math.max( top, this.r[ i ] );

		}

		return { at: ( Math.atan2( s, c ) + Math.PI * 2 ) % ( Math.PI * 2 ), top };

	}

}

// --- recalling a memory ----------------------------------------------------------------------

/**
 * A network in which every neuron is connected to every other, with connections set by the patterns it has stored, as Hopfield
 * described in 1982 and as the region CA3 of the hippocampus is wired according to Marr (1971) and later work: started from part of
 * a stored pattern, it settles into the whole of it.
 */
export class Recall {

	/**
	 * @param {Array<Int8Array>} patterns - Each +1 or -1 for every neuron.
	 */
	constructor( patterns ) {

		const n = patterns[ 0 ].length;
		this.n = n;
		this.patterns = patterns;
		this.w = new Float32Array( n * n );
		for ( const p of patterns ) for ( let i = 0; i < n; i ++ ) for ( let j = 0; j < n; j ++ ) if ( i !== j ) this.w[ i * n + j ] += p[ i ] * p[ j ] / n;
		this.x = new Int8Array( n ).fill( 1 );
		this.order = Array.from( { length: n }, ( _, i ) => i );
		this.next = 0;
		this.seed = 11;

	}

	random() {

		this.seed = ( this.seed * 16807 ) % 2147483647;
		return this.seed / 2147483647;

	}

	/** Starts from a stored pattern with a share of its neurons hidden (set at random) and the rest left as they were. */
	start( index, hidden ) {

		const p = this.patterns[ index ];
		for ( let i = 0; i < this.n; i ++ ) this.x[ i ] = this.random() < hidden ? ( this.random() < 0.5 ? 1 : - 1 ) : p[ i ];
		this.shuffle();
		return this;

	}

	shuffle() {

		for ( let i = this.n - 1; i > 0; i -- ) {

			const j = Math.floor( this.random() * ( i + 1 ) );
			[ this.order[ i ], this.order[ j ] ] = [ this.order[ j ], this.order[ i ] ];

		}

		this.next = 0;

	}

	/** The input to neuron i from all the others. */
	field( i ) {

		let h = 0;
		const row = i * this.n;
		for ( let j = 0; j < this.n; j ++ ) h += this.w[ row + j ] * this.x[ j ];
		return h;

	}

	/** Lets one neuron, the next in a shuffled order, take the sign of its input; returns whether it changed. */
	update() {

		const i = this.order[ this.next ++ ];
		if ( this.next >= this.n ) this.shuffle();
		const s = this.field( i ) >= 0 ? 1 : - 1, changed = s !== this.x[ i ];
		this.x[ i ] = s;
		return changed;

	}

	/** The network's energy, which never rises as neurons update, so the network can only run downhill into a memory. */
	energy() {

		let e = 0;
		for ( let i = 0; i < this.n; i ++ ) e -= 0.5 * this.x[ i ] * this.field( i );
		return e;

	}

	/** How closely the network's state matches each stored pattern, 1 for the same, -1 for its negative. */
	overlaps() {

		return this.patterns.map( ( p ) => {

			let m = 0;
			for ( let i = 0; i < this.n; i ++ ) m += p[ i ] * this.x[ i ];
			return m / this.n;

		} );

	}

}

// --- being frightened ----------------------------------------------------------------------

/**
 * When the signal from the eye reaches each place on the way to fear, milliseconds after the light reaches the eye. The amygdala's
 * 75 ms or so through the fast road is what Méndez-Bértolo and others (2016) recorded in people shown frightened faces, the visual cortex's
 * 60 ms and the recognition of what an object is by about 150 ms are the times usually measured in people and monkeys (Thorpe and
 * others, 1996), and the rest of the timings are this model's assumptions, given as such in the article.
 */
export const ROUTE = {
	thalamus: 30, // the pulvinar and the visual thalamus
	fast: 75, // the amygdala, through the superior colliculus and pulvinar
	cortex: 60, // the primary visual cortex
	known: 150, // the temporal cortex has worked out what the object is
	slow: 170, // that verdict reaches the amygdala and the prefrontal cortex
	judged: 260 // the prefrontal cortex has weighed it and acts on the amygdala
};

/**
 * The circuit of fear, each region a population whose activity runs from 0 to 1 and follows its input with its own time constant.
 * The amygdala hears a coarse picture through the fast road and a detailed one through the cortex, the prefrontal cortex holds it
 * back when the detailed picture is harmless, and the amygdala drives the hypothalamus and the brainstem, which raise the
 * heart rate through the nerves at once and with adrenaline over the next seconds.
 */
export class Fear {

	constructor() {

		this.control = 1; // how strongly the prefrontal cortex holds back the amygdala, 1 as in a calm adult
		this.reset();

	}

	reset() {

		this.t = - 200; // milliseconds since the object appeared
		this.seen = null; // { threat: 0 or 1 }, what the object really is, or nothing on the screen
		this.a = { thalamus: 0, cortex: 0, known: 0, amygdala: 0, prefrontal: 0, hypothalamus: 0, brainstem: 0 };
		this.adrenaline = 0; // in the blood, 0 to 1
		this.nerves = 0; // the sympathetic nerves' push on the heart, 0 to 1
		this.heart = 70; // beats per minute
		this.history = [];
		return this;

	}

	/** An object comes into view: a snake if `threat` is true, otherwise a stick of the same shape. */
	show( threat ) {

		this.reset();
		this.t = 0;
		this.seen = { threat };

	}

	/**
	 * @param {number} dt - Milliseconds.
	 */
	step( dt ) {

		const t = this.t += dt, a = this.a, on = ( d ) => this.seen && t >= d ? 1 : 0;
		const follow = ( key, target, tau ) => {

			a[ key ] += ( target - a[ key ] ) * ( 1 - Math.exp( - dt / tau ) );

		};

		// the coarse picture looks the same for a snake and a stick: a long curved shape on the ground
		follow( 'thalamus', on( ROUTE.thalamus ) * ( t < ROUTE.thalamus + 300 ? 1 : 0.7 ), 12 );
		follow( 'cortex', on( ROUTE.cortex ), 20 );
		follow( 'known', on( ROUTE.known ), 25 );
		const threat = this.seen ? ( this.seen.threat ? 1 : 0 ) : 0, known = a.known;
		// the prefrontal cortex acts once it has the verdict, and only when the verdict is that the thing is harmless
		const safe = on( ROUTE.judged ) * ( 1 - threat );
		follow( 'prefrontal', safe, 60 );
		const fast = on( ROUTE.fast ) * a.thalamus, slow = on( ROUTE.slow ) * known * threat;
		const drive = 1.4 * fast + 1.2 * slow - 2.2 * this.control * a.prefrontal;
		follow( 'amygdala', 1 / ( 1 + Math.exp( - 6 * ( drive - 0.5 ) ) ) * ( this.seen ? 1 : 0 ), 30 );
		follow( 'hypothalamus', a.amygdala, 80 );
		follow( 'brainstem', a.amygdala, 40 );
		// the nerves act within a second, the adrenaline from the adrenal glands builds and fades over many seconds
		this.nerves += ( a.hypothalamus - this.nerves ) * ( 1 - Math.exp( - dt / 600 ) );
		this.adrenaline += ( a.hypothalamus * 0.9 - this.adrenaline ) * ( 1 - Math.exp( - dt / ( a.hypothalamus > this.adrenaline ? 4000 : 20000 ) ) );
		const target = 70 + 30 * this.nerves + 25 * this.adrenaline;
		this.heart += ( target - this.heart ) * ( 1 - Math.exp( - dt / 700 ) );

	}

}

// --- learning to be afraid -------------------------------------------------------------------

/**
 * A tone and a shock meeting on the neurons of the lateral amygdala. The shock always makes them fire, the tone only through a
 * synapse that starts weak, and the synapse grows each time the tone and the firing come together, so that after a few pairings
 * the tone alone is enough (Blair and others, 2001, after Hebb). When the tone keeps coming with no shock, the prefrontal cortex
 * learns to hold the amygdala back, which leaves the first memory in place (Milad and Quirk, 2002).
 */
export class Conditioning {

	constructor() {

		this.reset();

	}

	reset() {

		this.tone = 0.05; // strength of the synapse from the tone to the amygdala, 0 to 1
		this.extinction = 0; // how strongly the prefrontal cortex has learned to hold the tone's fear back, 0 to 1
		this.trials = [];
		return this;

	}

	/** The amygdala's answer to the tone alone, 0 to 1, as the freezing it brings about. */
	fear() {

		return Math.max( 0, this.tone - this.extinction * this.tone * 0.95 );

	}

	/**
	 * One trial: the tone sounds, with or without a shock at its end.
	 *
	 * @param {boolean} shock
	 * @return {number} How afraid the tone made the animal before the shock came, 0 to 1.
	 */
	trial( shock ) {

		const before = this.fear();
		if ( shock ) {

			// Hebb: the tone's synapse grows in proportion to how much it is not yet predicting the shock
			this.tone += 0.35 * ( 1 - this.tone );
			this.extinction *= 0.5;

		} else if ( before > 0.1 ) {

			this.extinction += 0.25 * ( 1 - this.extinction ) * before / this.tone;

		}

		this.trials.push( { shock, fear: before } );
		return before;

	}

	/** Some time passes, and what was learned in extinction partly wears off while the fear memory does not (spontaneous recovery). */
	rest() {

		this.extinction *= 0.55;

	}

}
