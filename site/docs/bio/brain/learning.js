// Learning: how the timing of spikes changes a synapse, what a stronger synapse looks like, how a neuron comes to listen to the inputs
// that fire together, and how it keeps itself from running away while it learns.
import { Group, Vector3 } from 'naz.js';
import { Figure, Section, inkedInstances, inkedMesh, label, labelSize, line, mix, palette, parts, place, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { record } from './model.js';
import { Trace, seeded } from './plots.js';
import { COLORS, PLACES, ballGeometry, dendriteBranch, postsynapticGeometry, put, receptorGeometry, stdpWindow, synapseModel } from './synapse-model.js';
import { glow, scaleBar } from './synapse.js';

const _spot = { x: 0, y: 0, z: 0, visible: false };

/** One spike's voltage, from the Hodgkin and Huxley membrane, as samples every 0.05 ms from 2 ms before its peak. */
const SPIKE = ( () => {

	const run = record( ( t ) => t > 1 && t < 2 ? 20 : 0, 12, 0.05 ), peak = run.v.indexOf( Math.max( ...run.v ) ), out = [];
	for ( let i = Math.max( 0, peak - 40 ); i < run.v.length; i ++ ) out.push( run.v[ i ] );
	return out;

} )();

/** The voltage of a cell that spiked at time `at`, read at time t (ms). */
const spikeAt = ( t, at ) => {

	const i = Math.round( ( t - at ) / 0.05 ) + 40;
	return i >= 0 && i < SPIKE.length ? SPIKE[ i ] : - 65;

};

/**
 * A neuron of the simplest kind that still fires like one, which adds up its inputs and leaks, fires when it reaches a threshold and is
 * set back, with the constants Song, Miller and Abbott (2000) used: a 20 ms membrane, rest at −70 mV, threshold at −54 and reset to −60,
 * and synapses whose conductance, in units of the leak's, decays over 5 ms.
 */
class Integrator {

	constructor( inputs, gmax ) {

		this.n = inputs;
		this.gmax = gmax;
		this.w = new Float32Array( inputs ).fill( gmax * 0.5 );
		this.pre = new Float32Array( inputs );
		this.post = 0;
		this.v = - 70;
		this.g = 0;
		this.spikes = 0;
		this.fired = new Uint8Array( inputs );

	}

	/**
	 * @param {number} dt - Milliseconds.
	 * @param {function(number):boolean} input - Whether input i fires in this step.
	 * @param {Object|null} plastic - `{ up, down }`, the step in strength a pairing makes as a share of the most a synapse can have,
	 *     with depression `down` times potentiation; null for none.
	 * @return {boolean} Whether the neuron fired.
	 */
	step( dt, input, plastic ) {

		const decay = Math.exp( - dt / 20 );
		this.post *= decay;
		for ( let i = 0; i < this.n; i ++ ) {

			this.pre[ i ] *= decay;
			this.fired[ i ] = 0;
			if ( ! input( i ) ) continue;
			this.fired[ i ] = 1;
			this.g += this.w[ i ];
			if ( plastic ) {

				// the input fired after the cell: weaker, the more recently the cell fired
				this.pre[ i ] += plastic.up;
				this.w[ i ] = Math.max( 0, this.w[ i ] - plastic.down * this.post * this.gmax );

			}

		}

		this.g *= Math.exp( - dt / 5 );
		this.v += dt / 20 * ( - 70 - this.v + this.g * ( 0 - this.v ) );
		if ( this.v < - 54 ) return false;
		this.v = - 60;
		this.spikes ++;
		if ( plastic ) {

			// the cell fired after its inputs: stronger, the more recently each input fired
			this.post += plastic.up;
			for ( let i = 0; i < this.n; i ++ ) this.w[ i ] = Math.min( this.gmax, this.w[ i ] + this.pre[ i ] * this.gmax );

		}

		return true;

	}

}

export const figures = [
	{
		id: 'stdp',
		title: 'Timing decides',
		text: 'A synapse is strengthened when it helps its cell fire and weakened when it fires too late to have helped, and Bi and Poo showed it in 1998 by making one neuron spike a few milliseconds before or after another sixty times, which raised the strength of the synapse between them by up to about 80 percent when the <span class="naz-c3">input spike</span> came first and lowered it by up to about 30 percent when the <span class="naz-c4">cell\'s own spike</span> came first, the change falling away over a few tens of milliseconds either side, and the cause is the NMDA receptor of the last chapter, which lets in a burst of <span class="naz-c2">calcium</span> only when glutamate arrives just before the cell\'s spike drives out its magnesium, so that the slider, which sets the time between the two spikes, runs the sixty pairings and reads the change off the curves fitted to their measurements.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.28, - 0.6, 0.05 ] } ), model = synapseModel( { half: 1100 } ), group = new Group();
			group.scale.setScalar( 0.42 );
			group.add( model.root );
			s.root.add( group );
			const middle = new Vector3( 0, PLACES.dendriteY * 0.5 * 0.42, 0 ), keep = keeper( group, middle ), two = areas(), view = { width: 0, height: 0 }, lower = { x: 0, y: 0, w: 0, h: 0 };
			const graph = new Graph( { x: [ - 80, 80 ], y: [ - 0.4, 0.9 ], across: 'input spike to cell spike, milliseconds', up: 'change in strength after 60 pairings', xs: [ - 80, - 40, 0, 40, 80 ], ys: [ - 0.25, 0, 0.25, 0.5, 0.75 ], yText: ( v ) => `${ v > 0 ? '+' : v < 0 ? '−' : '' }${ Math.abs( Math.round( v * 100 ) ) }%` } );
			const timeline = new Graph( { x: [ - 40, 110 ], y: [ - 0.2, 2.4 ], across: 'milliseconds', xs: [ - 40, 0, 40, 80 ] } );
			const state = { clock: 0, pairs: 0, strength: 1 };
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.86 ),
				animated: true,
				control: s.control,
				label: 'A synapse whose bouton and spine flash as an input spike and the cell\'s own spike are paired, beside the curve of how much the pairing changes its strength against the time between the spikes',
				params: { gap: 10 },
				onParam() {

					state.pairs = 0;
					state.strength = 1;
					state.clock = 0;

				},
				update( f, dt ) {

					state.clock += dt;
					if ( state.clock > 0.5 ) {

						state.clock = 0;
						if ( state.pairs >= 60 ) {

							state.pairs = 0;
							state.strength = 1;

						} else {

							state.pairs ++;
							state.strength = 1 + stdpWindow( f.params.gap ) * state.pairs / 60;

						}

					}

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.5, 0.52 ), size = labelSize( 15 ), gap = f.params.gap;
					const top = { x: a.x, y: a.y, w: a.w, h: a.h * 0.6 };
					view.width = top.w;
					view.height = top.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, top.x, top.y, top.w, top.h );
					// the moment in each half second: the input spike at 0.1 s and the cell's at the gap, both slowed a hundred times
					const now = ( state.clock - 0.1 ) * 1000 / 4, pre = 0, post = gap;
					const flash = ( t ) => Math.max( 0, 1 - Math.abs( now - t ) / 6 );
					ctx.save();
					ctx.translate( top.x, top.y );
					place( view, model.root, s.camera, 0, PLACES.boutonY, 0, _spot );
					glow( ctx, _spot.x, _spot.y, 46, P.c3, flash( pre ) );
					place( view, model.root, s.camera, 0, PLACES.headY, 0, _spot );
					glow( ctx, _spot.x, _spot.y, 40, P.c4, flash( post ) );
					// calcium through the NMDA receptors, plentiful when glutamate came just before the spike
					const calcium = Math.max( 0, stdpWindow( gap ) ) / 0.777 * smoothstep( Math.max( pre, post ), Math.max( pre, post ) + 3, now ) * ( 1 - smoothstep( Math.max( pre, post ) + 6, Math.max( pre, post ) + 30, now ) );
					glow( ctx, _spot.x, _spot.y + 6, 34, P.c2, calcium );
					ctx.restore();
					// the two spikes in time
					Object.assign( lower, { x: a.x, y: a.y + a.h * 0.6, w: a.w, h: a.h * 0.4 } );
					timeline.frame( ctx, lower, 0 );
					label( ctx, `pairing ${ state.pairs } of 60, strength ${ Math.round( state.strength * 100 ) }% of what it was`, lower.x + 12, lower.y + size * 0.4, { color: state.strength >= 1 ? P.c3 : P.c4, size: labelSize( 14 ), align: 'left', halo: 0 } );
					ctx.save();
					ctx.beginPath();
					for ( let i = 0; i <= 300; i ++ ) {

						const t = - 40 + i / 2, y = timeline.py( 1.4 + ( spikeAt( t, pre ) + 65 ) / 105 );
						i === 0 ? ctx.moveTo( timeline.px( t ), y ) : ctx.lineTo( timeline.px( t ), y );

					}

					ctx.strokeStyle = P.c3;
					ctx.lineWidth = 2;
					ctx.stroke();
					ctx.beginPath();
					for ( let i = 0; i <= 300; i ++ ) {

						const t = - 40 + i / 2, y = timeline.py( ( spikeAt( t, post ) + 65 ) / 105 );
						i === 0 ? ctx.moveTo( timeline.px( t ), y ) : ctx.lineTo( timeline.px( t ), y );

					}

					ctx.strokeStyle = P.c4;
					ctx.stroke();
					ctx.restore();
					label( ctx, 'input', timeline.box.x + 4, timeline.py( 1.55 ), { color: P.c3, size: labelSize( 13 ), align: 'left', halo: 2 } );
					label( ctx, 'cell', timeline.box.x + 4, timeline.py( 0.15 ), { color: P.c4, size: labelSize( 13 ), align: 'left', halo: 2 } );
					graph.frame( ctx, { x: b.x + 6, y: b.y, w: b.w - 6, h: b.h }, 1 );
					line( ctx, graph.box.x, graph.py( 0 ), graph.box.x + graph.box.w, graph.py( 0 ), withAlpha( P.ink, 0.35 ), 1 );
					graph.curve( ctx, ( x ) => x > 0 ? stdpWindow( x ) : Number.NaN, P.c3, { from: 0.3, steps: 120 } );
					graph.curve( ctx, ( x ) => stdpWindow( x ), P.c4, { to: - 0.3, steps: 120 } );
					graph.point( ctx, gap, stdpWindow( gap ), gap > 0 ? P.c3 : P.c4 );
					label( ctx, 'input first: stronger', graph.px( 40 ), graph.py( 0.6 ), { color: P.c3, size: labelSize( 13 ), halo: 2 } );
					label( ctx, 'cell first: weaker', graph.px( - 45 ), graph.py( - 0.36 ), { color: P.c4, size: labelSize( 13 ), halo: 2 } );

				}
			} );
			fig.slider( slider, 'gap', { label: 'Time from the input spike to the cell\'s spike', color: P.c3, map: ( t ) => Math.round( - 80 + t * 160 ), unmap: ( v ) => ( v + 80 ) / 160, format: ( t ) => {

				const v = Math.round( - 80 + t * 160 );
				return v === 0 ? 'together' : v > 0 ? `the cell fires ${ v } ms after the input` : `the cell fires ${ - v } ms before the input`;

			} } );
			return fig;

		}
	},
	{
		id: 'growing',
		title: 'A stronger synapse, built',
		text: 'What strengthens a synapse is not a setting but a building job, and when Matsuzaki and others released glutamate onto single spines in 2004 so as to strengthen them, the <span class="naz-c4">spine head</span> swelled within a minute or two to well over twice its volume and then settled at roughly one and a half to two times, for as long as they watched, while more <span class="naz-c3">AMPA receptors</span>, carried up from stores inside the spine, were set into a larger <span class="naz-c4">postsynaptic density</span>, the number of receptors keeping step with the size of the head, so that the same release of glutamate now opens more channels, and the slider runs the hour after the synapse was strengthened, rebuilding the spine to the sizes read from their measurements, which are approximate.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.25, - 0.7, 0 ], drag: false } ), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } ), group = new Group(), model = new Group();
			const cache = new Map(), random = seeded( 22 ), receptor = receptorGeometry(), MAX = 110;
			const receptors = inkedInstances( receptor, MAX, { color: COLORS.ampa, width: 0.7, threshold: 80 } );
			const travelling = inkedInstances( receptor.clone(), 6, { color: COLORS.ampa, width: 0.7, threshold: 80 } );
			const store = inkedInstances( ballGeometry( 38, 10 ), 5, { color: '#C9B6D6', width: 0.8 } );
			for ( const mesh of [ receptors, travelling, store ] ) mesh.traverse( ( o ) => {

				if ( o.material ) {

					o.material.clippingPlanes = [ section.plane ];
					o.material.clipping = true;

				}

			} );
			model.add( receptors, travelling, store );
			group.scale.setScalar( 0.6 );
			group.add( model );
			s.root.add( group );
			let spine = null, psd = null, built = - 1, head = { r: 300, flat: 165, cy: 0 };
			/** The spine's volume as a share of what it was, at minutes after it was strengthened. */
			const growth = ( min ) => min <= 0 ? 1 : min < 2 ? 1 + 1.5 * smoothstep( 0, 2, min ) : 1.8 + 0.7 * Math.exp( - ( min - 2 ) / 6 );
			const build = ( v ) => {

				const key = Math.round( v * 20 ) / 20;
				if ( key === built ) return;
				built = key;
				let piece = cache.get( key );
				if ( ! piece ) {

					const headSize = 600 * Math.cbrt( key ), flat = Math.min( headSize / 2 - 40, 165 * Math.sqrt( key ) );
					const g = postsynapticGeometry( 900, { head: headSize, flat } );
					const plate = postsynapticDensity( flat );
					piece = { g, plate, headSize, flat };
					cache.set( key, piece );

				}

				if ( spine ) {

					model.remove( spine, psd );
					section.entries.length = 0;

				}

				spine = inkedMesh( piece.g, { color: COLORS.spine, cap: 'none', threshold: 70, width: 1 } );
				psd = inkedMesh( piece.plate, { color: COLORS.psd, cap: 'none', threshold: 70, width: 1 } );
				model.add( spine, psd );
				section.add( spine, { angle: - 45, spacing: 9 } );
				section.add( psd, { angle: 60, spacing: 9 } );
				const R = piece.headSize / 2;
				head = { r: R, flat: piece.flat, cy: - PLACES.top - R + piece.flat * piece.flat / ( 2 * R ) };
				// receptors in the density, as many as its area allows at the density of the unstrengthened spine
				const count = Math.min( MAX, Math.round( 40 * key ) );
				for ( let i = 0; i < MAX; i ++ ) {

					if ( i >= count ) {

						put( receptors, i, 0, 0, 0, 0.001 );
						continue;

					}

					const a = i * 2.399963, d = Math.sqrt( ( i + 0.5 ) / count ) * ( piece.flat - 14 );
					put( receptors, i, Math.cos( a ) * d, - PLACES.top - 1, Math.sin( a ) * d, 1, 1, 1 );

				}

				receptors.updateInk();
				for ( let i = 0; i < 5; i ++ ) put( store, i, ( random() - 0.5 ) * R * 0.6, head.cy - R * 0.25 + ( random() - 0.5 ) * 60, - 40 - random() * R * 0.4 );
				store.updateInk();

			};

			const middle = new Vector3( 0, ( - PLACES.top - 460 ) * 0.6, 0 ), two = areas(), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 };
			const graph = new Graph( { x: [ 0, 60 ], y: [ 0.8, 2.8 ], across: 'minutes after the synapse was strengthened', up: 'size of the spine head', xs: [ 0, 15, 30, 45, 60 ], ys: [ 1, 1.5, 2, 2.5 ], yText: ( v ) => `×${ v }` } );
			let clock = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.62 ),
				animated: true,
				label: 'A dendritic spine cut open, which swells and gains receptors in the hour after its synapse is strengthened, beside a graph of its size over that hour',
				params: { minutes: 0 },
				setup( f ) {

					build( growth( f.params.minutes ) );

				},
				onParam( f ) {

					build( growth( f.params.minutes ) );

				},
				update( f, dt ) {

					clock += dt;
					// receptors on their way from the stores to the density, while the spine is still growing
					const busy = f.params.minutes > 0.2 && f.params.minutes < 25;
					for ( let i = 0; i < 6; i ++ ) {

						const u = ( clock * 0.4 + i / 6 ) % 1;
						if ( ! busy ) {

							put( travelling, i, 0, 0, 0, 0.001 );
							continue;

						}

						const a = i * 1.9, d = head.flat * 0.7, y = head.cy + ( - PLACES.top - 1 - head.cy ) * u;
						put( travelling, i, Math.cos( a ) * d * u, y, - 30 - Math.abs( Math.sin( a ) ) * d * u, 1 );

					}

					travelling.updateInk();

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.52, 0.56 ), size = labelSize( 15 ), v = growth( f.params.minutes );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, 760 * 0.6 / Math.min( 1, view.width / view.height ), middle );
					section.update();
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					place( view, model, s.camera, 0, - PLACES.top - 30, 0, _spot );
					label( ctx, 'postsynaptic density', _spot.x, _spot.y - size * 1.4, { color: P.c4, size: labelSize( 13 ) } );
					place( view, model, s.camera, head.r * 0.7, head.cy, 0, _spot );
					label( ctx, 'spine head', _spot.x + 10, _spot.y, { color: P.c4, size: labelSize( 13 ), align: 'left' } );
					if ( f.params.minutes > 0.2 && f.params.minutes < 25 ) {

						place( view, model, s.camera, head.r * 0.1, head.cy - head.r * 0.45, - 40, _spot );
						label( ctx, 'receptors on their way up', _spot.x, _spot.y + size, { color: P.c3, size: labelSize( 13 ) } );

					}

					frame.w = a.w;
					frame.h = a.h;
					scaleBar( ctx, frame, s.camera, 200, 0.6, '200 nm' );
					ctx.restore();
					const vol = 4 / 3 * Math.PI * Math.pow( head.r / 1000, 3 ), count = Math.min( MAX, Math.round( 40 * Math.round( v * 20 ) / 20 ) );
					graph.frame( ctx, { x: b.x + 6, y: b.y, w: b.w - 6, h: b.h * 0.8 }, 1 );
					graph.curve( ctx, growth, P.c4, { steps: 200 } );
					graph.point( ctx, f.params.minutes, v, P.c4 );
					const ly = b.y + b.h * 0.8 + size * 0.4;
					label( ctx, `head ${ vol.toFixed( 3 ) } µm³, ${ count } AMPA receptors`, b.x + b.w / 2, ly, { color: P.text, size: labelSize( 14 ), halo: 0 } );
					label( ctx, `glutamate now opens ${ ( count / 40 ).toFixed( 1 ) } times the channels`, b.x + b.w / 2, ly + size * 1.3, { color: P.c3, size: labelSize( 13 ), halo: 0 } );

				}
			} );
			fig.slider( slider, 'minutes', { label: 'Minutes after it was strengthened', color: P.c4, map: ( t ) => t * 60, unmap: ( v ) => v / 60, format: ( t ) => t < 0.003 ? 'before' : `${ ( t * 60 ).toFixed( t < 0.1 ? 1 : 0 ) } minutes` } );
			return fig;

		}
	},
	{
		id: 'together',
		title: 'Listening to what fires together',
		text: 'Run the timing rule on a whole cell and something remarkable happens, which this neuron with 100 synapses shows, every input firing at random ten times a second but <span class="naz-c0">a quarter of them</span> sharing some of their spikes, as inputs from the same object in the world would, so that when they fire together they make the cell fire just after them and so are strengthened, while the others, whose spikes are as likely to come just after the cell\'s as just before, end up weakened, until the cell listens almost only to the group that fires together, without anyone telling it which inputs belong together, which is how Song, Miller and Abbott showed in 2000 that the timing rule finds patterns by itself, and the slider sets how much the group shares, the learning here being run four times faster than theirs so that it is over in a minute.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.45, - 0.2, 0 ], drag: false } ), group = new Group(), N = 100, G = 25, gmax = 0.1;
			const branch = dendriteBranch( { sets: [ { count: G, color: mix( COLORS.spine, P.c0, 0.55 ) }, { count: N - G, color: COLORS.spine } ], seed: 5 } );
			group.scale.setScalar( 0.075 );
			group.add( branch.root );
			s.root.add( group );
			const random = seeded( 9 ), cell = new Integrator( N, gmax ), plastic = { up: 0.02, down: 1.3 }, middle = new Vector3(), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 };
			const lit = new Float32Array( N ).fill( - 1e9 ), rates = new Trace( 120 ), gs = new Trace( 120, 2 );
			const chart = new Graph( { x: [ 0, N ], y: [ 0, 1 ], across: 'the 100 synapses', up: 'strength', ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			let clock = 0, common = false, since = 0, count = 0;
			const restart = () => {

				cell.w.fill( gmax * 0.5 );
				clock = 0;
				rates.filled = gs.filled = 0;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.95 ),
				animated: true,
				resettable: true,
				label: 'A length of dendrite with 100 spines that grow or shrink with the strength of their synapses as a neuron learns, above a chart of the strengths',
				params: { share: 0.3 },
				reset() {

					restart();

				},
				update( f, dt ) {

					// two seconds of the cell for each second, in fixed steps of half a millisecond, for at most a minute
					if ( clock > 60000 ) return;
					const h = 0.5, n = Math.round( Math.min( dt, 0.05 ) * 2000 / h ), c = f.params.share, p = 10 * h / 1000;
					for ( let k = 0; k < n; k ++ ) {

						clock += h;
						common = random() < p;
						cell.step( h, ( i ) => i < G ? ( random() < c ? common : random() < p * ( 1 - c ) ) : random() < p, plastic );
						for ( let i = 0; i < N; i ++ ) if ( cell.fired[ i ] ) lit[ i ] = clock;
						since += h;
						if ( since >= 500 ) {

							let a = 0, b = 0;
							for ( let i = 0; i < N; i ++ ) i < G ? a += cell.w[ i ] : b += cell.w[ i ];
							rates.push( ( cell.spikes - count ) * 2 );
							gs.push( a / G / gmax, b / ( N - G ) / gmax );
							count = cell.spikes;
							since = 0;

						}

					}

					for ( let i = 0; i < N; i ++ ) branch.size( i < G ? 0 : 1, i < G ? i : i - G, 0.55 + 0.9 * cell.w[ i ] / gmax );
					branch.update();

				},
				draw( f, ctx ) {

					const top = Math.round( f.height * ( narrow() ? 0.52 : 0.56 ) ), size = labelSize( 15 );
					view.width = f.width;
					view.height = top;
					s.frame( view, Math.max( 80, branch.length / 2 * 0.075 * 1.04 * top / f.width ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );
					for ( let i = 0; i < N; i ++ ) {

						const age = clock - lit[ i ];
						if ( age > 15 ) continue;
						const hd = branch.heads[ i < G ? 0 : 1 ][ i < G ? i : i - G ];
						place( view, branch.root, s.camera, hd[ 0 ], hd[ 1 ], hd[ 2 ], _spot );
						glow( ctx, _spot.x, _spot.y, 12, i < G ? P.c0 : P.c4, 0.8 * ( 1 - age / 15 ) );

					}

					label( ctx, `${ ( clock / 1000 ).toFixed( 0 ) } s of learning, the cell firing ${ rates.filled ? Math.round( rates.at( 0, rates.filled - 1 ) ) : 0 } times a second`, 12, size * 1.1, { color: P.text, size: labelSize( 14 ), align: 'left' } );
					frame.w = f.width;
					frame.h = top;
					scaleBar( ctx, frame, s.camera, 5000, 0.075, '5 micrometres' );
					chart.frame( ctx, { x: 0, y: top, w: f.width, h: f.height - top }, 1 );
					const bw = chart.box.w / N;
					for ( let i = 0; i < N; i ++ ) {

						const h = cell.w[ i ] / gmax * chart.box.h;
						ctx.fillStyle = i < G ? P.c0 : mix( COLORS.spine, P.ink, 0.25 );
						ctx.fillRect( chart.box.x + i * bw + bw * 0.15, chart.box.y + chart.box.h - h, bw * 0.7, h );

					}

					const last = gs.filled ? gs.filled - 1 : 0;
					label( ctx, `the group ${ Math.round( ( gs.filled ? gs.at( 0, last ) : 0.5 ) * 100 ) }%`, chart.box.x + chart.box.w - size * 7, chart.box.y - size * 2.3, { color: P.c0, size, align: 'right', halo: 0 } );
					label( ctx, `the rest ${ Math.round( ( gs.filled ? gs.at( 1, last ) : 0.5 ) * 100 ) }%`, chart.box.x + chart.box.w, chart.box.y - size * 2.3, { color: P.muted, size, align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'share', { label: 'How many spikes the group shares', color: P.c0, map: ( t ) => t * 0.5, unmap: ( v ) => v / 0.5, format: ( t ) => `${ Math.round( t * 50 ) }% of them` } );
			return fig;

		}
	},
	{
		id: 'balance',
		title: 'Keeping the balance',
		text: 'A rule that only strengthens what works would run away, every success making the next more likely until the cell fires all the time, and neurons guard against it by watching their own firing over hours and days and, when it drifts from where it belongs, scaling all their synapses up or down by the same factor, as Turrigiano and others found in 1998 when the synapses of neurons kept silent for two days had all grown in proportion, which brings the firing back without losing what was learned, because the <span class="naz-c0">strong synapses</span> stay strong and the weak stay weak relative to each other, and the slider changes how busy the inputs are while the cell, its days of adjusting compressed into seconds here, brings its firing back to about <span class="naz-c3">five spikes a second</span>.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.45, - 0.2, 0 ], drag: false } ), group = new Group(), N = 100, G = 25, gmax = 0.1, TARGET = 5;
			const branch = dendriteBranch( { sets: [ { count: G, color: mix( COLORS.spine, P.c0, 0.55 ) }, { count: N - G, color: COLORS.spine } ], seed: 5 } );
			group.scale.setScalar( 0.075 );
			group.add( branch.root );
			s.root.add( group );
			const random = seeded( 19 ), cell = new Integrator( N, gmax * 4 ), learned = new Float32Array( N ), middle = new Vector3(), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 };
			// what was learned in the last figure: the group strong and the rest weak, each a little different
			for ( let i = 0; i < N; i ++ ) learned[ i ] = gmax * ( i < G ? 0.85 + 0.15 * random() : 0.1 + 0.25 * random() );
			cell.w.set( learned );
			const history = new Trace( 160, 2 ), lit = new Float32Array( N ).fill( - 1e9 );
			const graph = new Graph( { x: [ 0, 160 ], y: [ 0, 25 ], across: 'days, squeezed into seconds', up: 'spikes a second', xs: [], ys: [ 5, 10, 20 ] } );
			let clock = 0, since = 0, count = 0, scale = 1;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.95 ),
				animated: true,
				label: 'A length of dendrite whose spines all grow or shrink together as the neuron brings its firing back to where it belongs, above a graph of its firing over the days',
				params: { busy: 10 },
				update( f, dt ) {

					const h = 0.5, n = Math.round( Math.min( dt, 0.05 ) * 2000 / h ), p = f.params.busy * h / 1000;
					for ( let k = 0; k < n; k ++ ) {

						clock += h;
						cell.step( h, () => random() < p, null );
						for ( let i = 0; i < N; i ++ ) if ( cell.fired[ i ] ) lit[ i ] = clock;
						since += h;
						if ( since >= 1000 ) {

							// each second of firing stands for hours: every synapse is scaled by the same factor towards the target
							const rate = cell.spikes - count;
							count = cell.spikes;
							since = 0;
							scale *= Math.exp( 0.12 * ( TARGET - rate ) / TARGET );
							scale = Math.max( 0.2, Math.min( 6, scale ) );
							for ( let i = 0; i < N; i ++ ) cell.w[ i ] = learned[ i ] * scale;
							history.push( rate, scale );

						}

					}

					for ( let i = 0; i < N; i ++ ) branch.size( i < G ? 0 : 1, i < G ? i : i - G, 0.45 + 0.9 * Math.min( 1.6, cell.w[ i ] / gmax ) );
					branch.update();

				},
				draw( f, ctx ) {

					const top = Math.round( f.height * ( narrow() ? 0.52 : 0.56 ) ), size = labelSize( 15 );
					view.width = f.width;
					view.height = top;
					s.frame( view, Math.max( 80, branch.length / 2 * 0.075 * 1.04 * top / f.width ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );
					for ( let i = 0; i < N; i ++ ) {

						const age = clock - lit[ i ];
						if ( age > 12 ) continue;
						const hd = branch.heads[ i < G ? 0 : 1 ][ i < G ? i : i - G ];
						place( view, branch.root, s.camera, hd[ 0 ], hd[ 1 ], hd[ 2 ], _spot );
						glow( ctx, _spot.x, _spot.y, 10, P.c4, 0.6 * ( 1 - age / 12 ) );

					}

					label( ctx, `every synapse at ×${ scale.toFixed( 2 ) } of what it learned`, 12, size * 1.1, { color: P.text, size: labelSize( 14 ), align: 'left' } );
					frame.w = f.width;
					frame.h = top;
					scaleBar( ctx, frame, s.camera, 5000, 0.075, '5 micrometres' );
					graph.frame( ctx, { x: 0, y: top, w: f.width, h: f.height - top }, 1 );
					line( ctx, graph.box.x, graph.py( TARGET ), graph.box.x + graph.box.w, graph.py( TARGET ), withAlpha( P.c3, 0.7 ), 1.2, [ 5, 4 ] );
					history.draw( ctx, graph, 0, P.c0 );
					const now = history.filled ? history.at( 0, history.filled - 1 ) : 0;
					label( ctx, `firing ${ now } times a second`, graph.box.x + graph.box.w, graph.box.y - size * 2.3, { color: P.c0, size, align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'busy', { label: 'How busy the inputs are', color: P.c0, map: ( t ) => 2 + t * 28, unmap: ( v ) => ( v - 2 ) / 28, format: ( t ) => `${ ( 2 + t * 28 ).toFixed( 0 ) } spikes a second each` } );
			return fig;

		}
	}
];

/** The density under the membrane at the top of a spine whose flat top is `flat` nm in radius. */
function postsynapticDensity( flat ) {

	const top = - PLACES.top;
	return parts.revolve( [[ 0, top - 48 ], [ flat - 25, top - 46 ], [ flat, top - 32 ], [ flat - 2, top - 3 ], [ 0, top - 3 ]], 48 );

}
