// Networks and rhythms: a neuron simple enough to run a thousand of, two neurons that drive and silence each other, a thousand of them
// in a column of cortex, the rhythm they fall into and what happens when the balance between excitation and inhibition tips.
import { Vector3 } from 'naz.js';
import { Figure, inkedMesh, label, labelSize, line, palette, place, sculpt, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, panes, wide } from '../../computers/panes.js';
import { Trace } from './plots.js';
import { LAYERS, basketGeometry, cells, column, pyramidalGeometry, stand } from './network-cells.js';
import { KINDS, Network, Spiker, random, spectrum } from './network-model.js';

const TAU = Math.PI * 2;

/** How long a neuron stays lit after it fires, model milliseconds. */
const AFTERGLOW = 22;

const millivolts = ( v ) => v === 0 ? '0' : v > 0 ? `+${ v }` : `−${ - v }`;

/** The legend of a graph, written right to left above its top edge: [ text, colour ] pairs. */
function legend( ctx, graph, items, size ) {

	let x = graph.box.x + graph.box.w;
	ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	for ( const [ text, color ] of items ) {

		label( ctx, text, x, graph.box.y - size * 2.3, { color, size, align: 'right', halo: 0 } );
		x -= ctx.measureText( text ).width + size * 1.2;

	}

}

/**
 * A figure with Izhikevich's network standing in a column of cortex on the left, its neurons lighting up as they fire, and whatever
 * `side` draws on the right.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {Object} o.params
 * @param {function(Network, Object):void} o.apply - Sets the network from the figure's parameters.
 * @param {function(Figure, CanvasRenderingContext2D, Object, Object):void} o.side - Draws the right-hand area, given the state.
 * @param {function(Object, Network):void} [o.record] - Called after every millisecond with the state.
 * @param {string} o.label
 * @param {number} [o.share=0.42] - Of the width for the column.
 * @return {Figure}
 */
function columnFigure( container, { params, apply, side, record, label: description, share = 0.42, aspect = 1.6, tall = 0.62 } ) {

	const net = new Network(), placed = column( net.excitatory, net.inhibitory, random( 9 ) ), s = stage( { euler: [ 0.16, - 0.5, 0 ] } ), two = areas();
	s.root.add( placed.root );
	const middle = new Vector3(), keep = keeper( placed.root, middle ), view = { width: 0, height: 0 }, marks = LAYERS.map( () => ( { x: 0, y: 0, z: 0, visible: false } ) );
	const state = { spikes: [], rate: 0, clock: 0, counts: new Float32Array( 1000 ), together: 0 };
	let owed = 0;
	const fig = new Figure( container, {
		aspect: wide( aspect, tall ),
		animated: true,
		exclusive: true,
		control: s.control,
		label: description,
		params,
		update( f, dt ) {

			apply( net, f.params );
			owed += Math.min( dt, 0.05 ) * 500; // half the speed of life, so that the flashes can be followed
			while ( owed >= 1 ) {

				owed -= 1;
				const count = net.step();
				state.clock = net.t;
				state.counts[ net.t % 1000 ] = count;
				for ( let i = 0; i < net.n; i ++ ) if ( net.fired[ i ] ) state.spikes.push( net.t, i );
				if ( record ) record( state, net );

			}

			while ( state.spikes.length && state.spikes[ 0 ] < net.t - 1000 ) state.spikes.splice( 0, 2 );
			let total = 0;
			for ( let k = 0; k < 1000; k ++ ) total += state.counts[ k ];
			state.rate = total / net.n;
			const pa = placed.pyramids.activity, ba = placed.baskets.activity;
			for ( let i = 0; i < net.n; i ++ ) {

				const a = Math.exp( - ( net.t - net.last[ i ] ) / AFTERGLOW );
				if ( i < net.excitatory ) pa[ i ] = a;
				else ba[ i - net.excitatory ] = a;

			}

			placed.pyramids.refresh();
			placed.baskets.refresh();

		},
		draw( f, ctx ) {

			const [ a, b ] = panes( two, f, share, 0.52 ), size = labelSize( 13 );
			view.width = a.w;
			view.height = a.h;
			s.frame( view, keep( view, 0 ), middle );
			f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
			ctx.save();
			ctx.translate( a.x, a.y );
			LAYERS.forEach( ( layer, i ) => {

				const p = place( view, placed.root, s.camera, placed.radius + 40, ( layer.top + layer.bottom ) / 2, 0, marks[ i ] );
				label( ctx, i === 0 ? 'layer I' : layer.name, p.x + 4, p.y, { color: withAlpha( palette().text, 0.8 ), size, align: 'left' } );

			} );
			ctx.restore();
			side( f, ctx, b, state );

		}
	} );
	return fig;

}

export const figures = [
	{
		id: 'kinds',
		title: 'A neuron in two equations',
		text: 'Hodgkin and Huxley\'s equations take four quantities and steps of a hundredth of a millisecond for every patch of membrane, which is too slow to run a thousand neurons together, and in 2003 Izhikevich found that two equations, one for the voltage and one for a <span class="naz-c3">recovery</span> that pulls it back down, can be tuned with four numbers to fire in the patterns recorded from real neurons of the cortex, the steady spikes of a <span class="naz-c0">regular spiking</span> pyramidal cell, the opening burst of an intrinsically bursting one, the rapid bursts of a chattering one and the fast unflagging spikes of an inhibitory basket cell, so that the figure shows the shape of each kind and the slider pushes current into it.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), s = stage( { euler: [ 0.1, - 0.4, 0 ] } ), two = areas(), keys = Object.keys( KINDS );
			const pyramid = cells( pyramidalGeometry( 110 ), 1, { color: '#E2C2B6', glow: '#FFB12E' } ), basket = cells( basketGeometry(), 1, { color: '#AFC6E4', glow: '#4A90D6' } );
			stand( pyramid, 0, new Vector3( 0, - 50, 0 ), new Vector3( 0, 1, 0 ), 1 );
			stand( basket, 0, new Vector3( 0, 0, 0 ), new Vector3( 0, 1, 0 ), 2.2 );
			pyramid.refresh();
			basket.refresh();
			s.root.add( pyramid, basket );
			const middle = new Vector3(), keepP = ball( 100 );
			const neuron = { cell: new Spiker( KINDS.regular ), last: - 1e9, t: 0 }, trace = new Trace( 1200, 2 ), view = { width: 0, height: 0 };
			trace.fill( - 65, 0 );
			const graph = new Graph( { x: [ 0, 1200 ], y: [ - 85, 40 ], across: 'the last 300 milliseconds', up: 'millivolts inside', ys: [ - 65, 0, 30 ], yText: millivolts } );
			let owed = 0, kind = 0, spikes = [];
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.9 ),
				animated: true,
				control: s.control,
				label: 'A neuron of the chosen kind, which lights up as it fires, beside a graph of its voltage in Izhikevich\'s model',
				params: { kind: 0, input: 10 },
				onParam( f, key ) {

					if ( key === 'kind' && f.params.kind !== kind ) {

						kind = f.params.kind;
						neuron.cell = new Spiker( KINDS[ keys[ kind ] ] );
						trace.fill( - 65, 0 );
						spikes = [];

					}

				},
				update( f, dt ) {

					owed += Math.min( dt, 0.05 ) * 120; // the model runs eight times slower than life
					while ( owed >= 0.25 ) {

						owed -= 0.25;
						neuron.t += 0.25;
						if ( neuron.cell.step( 0.25, f.params.input ) ) {

							neuron.last = neuron.t;
							spikes.push( neuron.t );

						}

						trace.push( neuron.cell.v, neuron.cell.u );

					}

					spikes = spikes.filter( ( t ) => neuron.t - t < 1000 );
					const glow = Math.exp( - ( neuron.t - neuron.last ) / 6 ), fast = keys[ kind ] === 'fast';
					pyramid.visible = ! fast;
					basket.visible = fast;
					( fast ? basket : pyramid ).activity[ 0 ] = glow;
					( fast ? basket : pyramid ).refresh();

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.4, 0.48 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keepP( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					write( ctx, KINDS[ keys[ kind ] ].name, a.x + a.w / 2, a.y + a.h - size * 0.9, KINDS[ keys[ kind ] ].excitatory ? P.c0 : P.c3, size );
					graph.frame( ctx, b, 1 );
					trace.draw( ctx, graph, 0, KINDS[ keys[ kind ] ].excitatory ? P.c0 : P.c3 );
					legend( ctx, graph, [[ spikes.length > 1 ? `${ spikes.length } spikes a second` : spikes.length ? 'one spike' : 'silent', P.text ]], size );

				}
			} );
			fig.segmented( seg, 'kind', [ 'Regular', 'Bursting', 'Chattering', 'Fast' ], { label: 'Kind of neuron' } );
			fig.slider( slider, 'input', { label: 'Current pushed in', color: P.c4, map: ( t ) => t * 20, unmap: ( v ) => v / 20, format: ( t ) => `${ ( t * 20 ).toFixed( 1 ) } units` } );
			return fig;

		}
	},
	{
		id: 'pair',
		title: 'One that drives and one that silences',
		text: 'Four in five neurons of the cortex are <span class="naz-c0">pyramidal cells</span>, which excite the neurons their axons reach, and most of the rest are inhibitory, like the <span class="naz-c3">basket cell</span>, whose axon wraps round the bodies of pyramidal cells and holds them back, so that when the pyramidal cell here fires it drives the basket cell, which fires in turn and checks it, and when the basket cell is driven harder from elsewhere it can silence the pyramidal cell altogether, which is how one neuron says yes and another says no in every circuit that follows.',
		controls: [ 'slider', 'slider' ],
		build( container, sliderE, sliderI ) {

			const P = palette(), s = stage( { euler: [ 0.12, - 0.3, 0 ] } ), two = areas();
			const pyramid = cells( pyramidalGeometry( 130 ), 1, { color: '#E2C2B6', glow: '#FFB12E' } ), basket = cells( basketGeometry(), 1, { color: '#AFC6E4', glow: '#4A90D6' } );
			const E = new Vector3( - 70, - 40, 0 ), I = new Vector3( 70, - 10, 0 );
			stand( pyramid, 0, E, new Vector3( 0, 1, 0 ), 1 );
			stand( basket, 0, I, new Vector3( 0, 1, 0 ), 1.25 );
			pyramid.refresh();
			basket.refresh();
			// the two axons: the pyramidal cell's runs down and across to the basket cell, the basket cell's curls back round the pyramid
			const toI = [[ - 70, - 66, 0 ], [ - 50, - 92, 6 ], [ 10, - 96, 8 ], [ 50, - 60, 4 ], [ 62, - 22, 0 ]];
			const toE = [[ 76, - 20, - 4 ], [ 60, 30, - 8 ], [ - 10, 44, - 10 ], [ - 52, 20, - 8 ], [ - 64, - 2, - 6 ], [ - 82, - 12, 0 ]];
			s.root.add( pyramid, basket );
			for ( const [ path, color ] of [[ toI, '#E2C2B6' ], [ toE, '#AFC6E4' ]] ) s.root.add( tube( sculpt.smoothPath( path, 6 ), color ) );
			const middle = new Vector3( 0, - 20, 0 ), keep = ball( 150 ), view = { width: 0, height: 0 };
			const e = new Spiker( KINDS.regular ), inh = new Spiker( KINDS.fast ), trace = new Trace( 1600, 2 ), pathE = sculpt.smoothPath( toI, 6 ), pathI = sculpt.smoothPath( toE, 6 );
			const pending = [], beads = [], spot = { x: 0, y: 0, z: 0, visible: false };
			trace.fill( - 65, - 65 );
			const graph = new Graph( { x: [ 0, 1600 ], y: [ - 85, 40 ], across: 'the last 400 milliseconds', up: 'millivolts inside', ys: [ - 65, 0, 30 ], yText: millivolts } );
			let owed = 0, t = 0, gE = 0, gI = 0, lastE = - 1e9, lastI = - 1e9, countE = [], countI = [];
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.95 ),
				animated: true,
				control: s.control,
				label: 'A pyramidal cell and a basket cell joined by their axons, with spikes running between them, beside the voltage of each',
				params: { driveE: 9, driveI: 0 },
				update( f, dt ) {

					owed += Math.min( dt, 0.05 ) * 100;
					while ( owed >= 0.25 ) {

						owed -= 0.25;
						t += 0.25;
						// a spike arrives 2 ms after it leaves, and opens synapses that close over 5 ms (excitation) or 8 ms (inhibition)
						while ( pending.length && pending[ 0 ].at <= t ) {

							const p = pending.shift();
							if ( p.to === 'I' ) gI += 9;
							else gE += 7;

						}

						gI *= Math.exp( - 0.25 / 5 );
						gE *= Math.exp( - 0.25 / 8 );
						if ( e.step( 0.25, f.params.driveE - gE ) ) {

							lastE = t;
							countE.push( t );
							pending.push( { at: t + 2, to: 'I' } );
							beads.push( { from: 'E', t } );

						}

						if ( inh.step( 0.25, f.params.driveI + gI ) ) {

							lastI = t;
							countI.push( t );
							pending.push( { at: t + 2, to: 'E' } );
							beads.push( { from: 'I', t } );

						}

						pending.sort( ( x, y ) => x.at - y.at );
						trace.push( e.v, inh.v );

					}

					countE = countE.filter( ( x ) => t - x < 1000 );
					countI = countI.filter( ( x ) => t - x < 1000 );
					while ( beads.length && t - beads[ 0 ].t > 3 ) beads.shift();
					pyramid.activity[ 0 ] = Math.exp( - ( t - lastE ) / 5 );
					basket.activity[ 0 ] = Math.exp( - ( t - lastI ) / 5 );
					pyramid.refresh();
					basket.refresh();
					fig.state.t = t;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.44, 0.5 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					for ( const bead of beads ) {

						const path = bead.from === 'E' ? pathE : pathI, u = Math.min( 1, ( t - bead.t ) / 2 ), k = u * ( path.length - 1 ), i = Math.min( path.length - 2, Math.floor( k ) ), w = k - i;
						const q = path[ i ].map( ( c, j ) => c + ( path[ i + 1 ][ j ] - c ) * w );
						place( view, s.root, s.camera, q[ 0 ], q[ 1 ], q[ 2 ], spot );
						ctx.fillStyle = bead.from === 'E' ? P.c0 : P.c3;
						ctx.globalAlpha = smoothstep( 1.4, 1, u ) * 0.6 + 0.4;
						ctx.beginPath();
						ctx.arc( spot.x, spot.y, 5, 0, TAU );
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					const pE = place( view, s.root, s.camera, E.x, E.y - 34, E.z, { x: 0, y: 0, z: 0 } ), pI = place( view, s.root, s.camera, I.x, I.y - 40, I.z, { x: 0, y: 0, z: 0 } );
					write( ctx, 'pyramidal cell', pE.x, pE.y + size, P.c0, size );
					write( ctx, 'basket cell', pI.x, pI.y + size, P.c3, size );
					ctx.restore();
					graph.frame( ctx, b, 1 );
					trace.draw( ctx, graph, 1, withAlpha( P.c3, 0.9 ), 2 );
					trace.draw( ctx, graph, 0, P.c0 );
					legend( ctx, graph, [[ `basket ${ countI.length } a second`, P.c3 ], [ `pyramidal ${ countE.length } a second`, P.c0 ]], size );

				}
			} );
			fig.slider( sliderE, 'driveE', { label: 'Drive to the pyramidal cell', color: P.c0, map: ( v ) => v * 20, unmap: ( v ) => v / 20, format: ( v ) => `${ ( v * 20 ).toFixed( 1 ) } units` } );
			fig.slider( sliderI, 'driveI', { label: 'Drive to the basket cell from elsewhere', color: P.c3, map: ( v ) => v * 12, unmap: ( v ) => v / 12, format: ( v ) => `${ ( v * 12 ).toFixed( 1 ) } units` } );
			return fig;

		}
	},
	{
		id: 'column',
		title: 'A thousand neurons',
		text: 'The cortex is a sheet about 2.6 millimetres thick in six layers, and here a thousand neurons stand in a piece of it 0.8 millimetres across, 800 excitatory and 200 inhibitory as in Izhikevich\'s network of 2003, each connected to every other with a random strength and each driven by a random trickle of input standing for what the thalamus sends, drawn larger than life and lit for a moment whenever they fire, with every spike of the last second marked on the right, <span class="naz-c0">excitatory</span> above and <span class="naz-c3">inhibitory</span> below, where without anyone arranging it the neurons begin to fire together in waves, and the slider turns the input from the thalamus up and down.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), raster = new Graph( { x: [ 0, 1000 ], y: [ 0, 1000 ], across: 'the last second', up: 'neuron', xs: [], ys: [] } );
			const fig = columnFigure( container, {
				params: { drive: 1 },
				label: 'A column of cortex with a thousand neurons that light up as they fire, beside a record of every spike in the last second',
				apply( net, p ) {

					net.drive = p.drive;

				},
				side( f, ctx, b, state ) {

					const size = labelSize( 15 );
					raster.frame( ctx, b, 1 );
					const box = raster.box, now = state.clock;
					for ( let k = 0; k < state.spikes.length; k += 2 ) {

						const t = state.spikes[ k ], i = state.spikes[ k + 1 ], x = box.x + box.w * ( 1 - ( now - t ) / 1000 ), y = box.y + box.h * i / 1000;
						ctx.fillStyle = i < 800 ? P.c0 : P.c3;
						ctx.fillRect( x, y, 1.6, 1.6 );

					}

					line( ctx, box.x, box.y + box.h * 0.8, box.x + box.w, box.y + box.h * 0.8, withAlpha( P.ink, 0.3 ), 1 );
					legend( ctx, raster, [[ `${ state.rate.toFixed( 1 ) } spikes a second each`, P.text ]], size );

				}
			} );
			fig.slider( slider, 'drive', { label: 'Input from the thalamus', color: P.c4, map: ( v ) => 0.4 + v * 1.2, unmap: ( v ) => ( v - 0.4 ) / 1.2, format: ( v ) => `${ Math.round( ( 0.4 + v * 1.2 ) * 100 ) }% of the model's own` } );
			return fig;

		}
	},
	{
		id: 'rhythm',
		title: 'A rhythm appears',
		text: 'An electrode on the scalp picks up the summed currents of millions of neurons, and since the neurons in a column fire in waves, that sum rises and falls in a <span class="naz-c4">rhythm</span>, which Berger first recorded from a human head in 1929, and the spectrum on the right, worked out live from the last second, shows how much of each frequency the rhythm holds, so that with the input as Izhikevich set it the network hums near 10 times a second like the alpha rhythm of a resting brain, and when the input is turned up it moves into the faster gamma rhythm of 30 to 80 a second that goes with an alert, attending brain, which is the same change seen when a person opens their eyes and looks.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), signal = new Float32Array( 1024 ), power = new Float32Array( 512 ), smooth = new Float32Array( 512 ), trace = new Trace( 1000 );
			let filled = 0, since = 0, peak = 0, top = 1, eeg = 0;
			const sum = new Graph( { x: [ 0, 1000 ], y: [ 0, 1 ], across: 'the last second', up: 'summed current', xs: [], ys: [] } );
			const spec = new Graph( { x: [ 0, 80 ], y: [ 0, 1.05 ], across: 'times a second', up: 'how much of each', xs: [ 0, 10, 20, 40, 60, 80 ], ys: [] } );
			const fig = columnFigure( container, {
				params: { drive: 1 },
				share: 0.34,
				tall: 0.5,
				label: 'A column of cortex with a thousand neurons beside the sum of their currents over the last second and the spectrum of its rhythm',
				apply( net, p ) {

					net.drive = p.drive;

				},
				record( state, net ) {

					signal.copyWithin( 0, 1 );
					// the skull and scalp smooth the currents, so the sum is smoothed over a few milliseconds as an electrode sees it
					eeg += ( net.field - eeg ) / 4;
					signal[ 1023 ] = eeg;
					trace.push( eeg );
					filled ++;
					if ( ++ since >= 100 && filled > 1024 ) {

						since = 0;
						spectrum( signal, power );
						let best = 0;
						top = 0;
						for ( let k = 0; k < 512; k ++ ) {

							smooth[ k ] = smooth[ k ] * 0.6 + power[ k ] * 0.4;
							if ( k > 3 && k < 82 && smooth[ k ] > top ) {

								top = smooth[ k ];
								best = k;

							}

						}

						peak = best * 1000 / 1024;

					}

				},
				side( f, ctx, b ) {

					const size = labelSize( 15 ), half = { x: b.x, y: b.y, w: b.w, h: b.h * 0.5 }, low = { x: b.x, y: b.y + b.h * 0.5, w: b.w, h: b.h * 0.5 };
					let high = 0.5;
					for ( let i = 0; i < trace.filled; i ++ ) high = Math.max( high, trace.at( 0, i ) );
					sum.y[ 1 ] = sum.y[ 1 ] * 0.95 + high * 1.1 * 0.05;
					sum.frame( ctx, half, 1 );
					trace.draw( ctx, sum, 0, P.c4, 1.8 );
					spec.frame( ctx, low, 1 );
					for ( const [ from, to, name ] of [[ 8, 12, 'alpha' ], [ 30, 80, 'gamma' ]] ) {

						ctx.fillStyle = withAlpha( P.c4, 0.08 );
						ctx.fillRect( spec.px( from ), spec.box.y, spec.px( to ) - spec.px( from ), spec.box.h );
						label( ctx, name, ( spec.px( from ) + spec.px( to ) ) / 2, spec.box.y + size * 0.7, { color: P.muted, size: labelSize( 13 ), halo: 0 } );

					}

					if ( filled > 1024 && top > 0 ) {

						ctx.beginPath();
						for ( let k = 0; k <= 82; k ++ ) {

							const x = spec.px( k * 1000 / 1024 ), y = spec.py( smooth[ k ] / top );
							k === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.strokeStyle = P.c4;
						ctx.lineWidth = 2.5;
						ctx.stroke();
						legend( ctx, spec, [[ `strongest at ${ peak.toFixed( 0 ) } a second`, P.c4 ]], size );

					} else legend( ctx, spec, [[ 'listening…', P.muted ]], size );

				}
			} );
			fig.slider( slider, 'drive', { label: 'Input from the thalamus', color: P.c4, map: ( v ) => 0.6 + v, unmap: ( v ) => v - 0.6, format: ( v ) => `${ Math.round( ( 0.6 + v ) * 100 ) }% of the model's own` } );
			return fig;

		}
	},
	{
		id: 'balance',
		title: 'When the balance tips',
		text: 'Every spike of an excitatory neuron is met by inhibition close behind it, and this balance keeps any one wave from taking over, so that the slider, which weakens the <span class="naz-c3">inhibitory</span> connections, lets the excitation feed on itself until nearly every neuron fires at once in huge regular waves a few times a second, the runaway synchrony of an epileptic seizure, which is why many drugs against epilepsy work by strengthening inhibition, and why the share of neurons firing together, read off below, is so small in a healthy brain.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), trace = new Trace( 1000 ), sum = new Graph( { x: [ 0, 1000 ], y: [ 0, 1 ], across: 'the last second', up: 'summed current', xs: [], ys: [] } );
			const share = new Graph( { x: [ 0, 1000 ], y: [ 0, 1 ], across: '', up: 'share firing in one 5 ms window', xs: [], ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } ), together = new Trace( 1000 );
			let window5 = 0;
			const fig = columnFigure( container, {
				params: { inhibition: 1 },
				share: 0.34,
				tall: 0.5,
				label: 'A column of cortex whose inhibition can be weakened until its neurons fire together as in a seizure, beside the summed current and the share of neurons firing at once',
				apply( net, p ) {

					net.inhibition = p.inhibition;

				},
				record( state, net ) {

					trace.push( net.field );
					window5 = window5 * Math.exp( - 1 / 5 ) + state.counts[ net.t % 1000 ];
					together.push( Math.min( 1, window5 / net.n ) );

				},
				side( f, ctx, b ) {

					const size = labelSize( 15 ), top = { x: b.x, y: b.y, w: b.w, h: b.h * 0.55 }, low = { x: b.x, y: b.y + b.h * 0.55, w: b.w, h: b.h * 0.45 };
					let high = 1;
					for ( let i = 0; i < trace.filled; i ++ ) high = Math.max( high, trace.at( 0, i ) );
					sum.y[ 1 ] = sum.y[ 1 ] * 0.9 + high * 1.1 * 0.1;
					sum.frame( ctx, top, 1 );
					trace.draw( ctx, sum, 0, P.c4, 1.8 );
					share.frame( ctx, low, 1 );
					together.draw( ctx, share, 0, P.c5, 1.8 );
					let most = 0;
					for ( let i = 0; i < together.filled; i ++ ) most = Math.max( most, together.at( 0, i ) );
					legend( ctx, share, [[ `at most ${ Math.round( most * 100 ) }%`, most > 0.3 ? P.c5 : P.text ]], size );

				}
			} );
			fig.slider( slider, 'inhibition', { label: 'Strength of inhibition', color: P.c3, map: ( v ) => 0.2 + v * 1.0, unmap: ( v ) => ( v - 0.2 ) / 1.0, format: ( v ) => `${ Math.round( ( 0.2 + v ) * 100 ) }% of the model's own` } );
			return fig;

		}
	}
];

/** A tube along a path, inked like the cells, for an axon. */
function tube( path, color ) {

	return inkedMesh( sculpt.sweep( path, 1.8, { around: 10, startRound: true, endRound: true } ), { color, cap: 'none', lineTint: 0.7, width: 0.9 } );

}

/** What `keeper` gives for a model that fits in a ball of this radius about the middle, for models made of instanced copies. */
function ball( radius ) {

	return ( f, rest = 0 ) => Math.max( rest, radius * 1.03 / Math.min( 1, f.width / f.height ) );

}
