// One neuron: the spike it fires once enough current has pushed in, and the two kinds of channel in its skin that make the spike,
// both from the equations Hodgkin and Huxley fitted to their measurements in 1952.
import { Figure, label, labelSize, line, mix, palette, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Graph, narrow, wide } from '../../computers/panes.js';
import { HH, Neuron } from './model.js';
import { Trace, along, drawNeuron, neuronShape, seeded } from './plots.js';

const DT = 0.01; // milliseconds per step of the model

/** Splits a figure into a band across the top and the rest below. */
function bands( f, share ) {

	const h = Math.round( f.height * share );
	return [ { x: 0, y: 0, w: f.width, h }, { x: 0, y: h, w: f.width, h: f.height - h } ];

}

export const figures = [
	{
		id: 'spike',
		title: 'A spike',
		text: 'A neuron is a cell whose <span class="naz-c4">dendrites</span> gather what other neurons tell it, and every message pushes a little current into it, which raises the voltage inside from its resting −65 millivolts, and nothing much happens until the voltage reaches about −55, when the neuron suddenly fires a <span class="naz-c0">spike</span>, a jump to +40 millivolts and back that lasts a millisecond and runs down its axon to the next neurons, so that the slider, which sets the current pushed in, can make the neuron fire faster but never fire half a spike, because a spike is all or nothing and how much a neuron has to say is carried only by how often it fires.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), cell = new Neuron(), shape = neuronShape( 5, 2.6 ), trace = new Trace( 3000 ), random = seeded( 3 );
			const graph = new Graph( { x: [ 0, 3000 ], y: [ - 85, 50 ], across: 'the last 60 milliseconds', up: 'millivolts inside', ys: [ - 65, 0, 40 ], yText: ( v ) => v === 0 ? '0' : v > 0 ? `+${ v }` : `−${ - v }` } );
			const pulses = [], inflow = [];
			let last = - 1e9, gap = 0;
			let clock = 0;
			trace.fill( HH.rest );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.82 ),
				animated: true,
				label: 'A neuron with its dendrites and axon above a graph of the voltage inside it, which spikes when enough current is pushed in',
				params: { current: 8 },
				update( f, dt ) {

					const ms = Math.min( dt, 0.05 ) * 30, steps = Math.round( ms / DT );
					for ( let i = 0; i < steps; i ++ ) {

						clock += DT;
						if ( cell.step( DT, f.params.current ) ) {

							pulses.push( clock );
							gap = clock - last;
							last = clock;

						}

						if ( i % 2 === 0 ) trace.push( cell.v );

					}

					while ( pulses.length && clock - pulses[ 0 ] > 6 ) pulses.shift();
					// charge flowing in along the dendrites, as much as the current pushed in
					if ( random() < f.params.current / 12 ) inflow.push( { branch: Math.floor( random() * shape.branches.length ), t: 0 } );
					for ( const p of inflow ) p.t += dt * 1.6;
					while ( inflow.length && inflow[ 0 ].t > 1 ) inflow.shift();

				},
				draw( f, ctx ) {

					const [ a, b ] = bands( f, narrow() ? 0.42 : 0.47 ), area = { x: a.x + 4, y: a.y + a.h * 0.04, w: a.w - 8, h: a.h * 0.92 };
					const hot = smoothstep( - 60, 20, cell.v );
					const to = drawNeuron( ctx, shape, area, { body: mix( '#E9CFC6', P.c0, hot ) } );
					ctx.fillStyle = P.c4;
					for ( const p of inflow ) {

						const pts = shape.branches[ p.branch ].points, [ x, y ] = to( ...along( pts, 1 - p.t ) );
						ctx.globalAlpha = smoothstep( 0, 0.2, p.t ) * smoothstep( 1, 0.8, p.t );
						ctx.beginPath();
						ctx.arc( x, y, 2.4, 0, Math.PI * 2 );
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					// each spike runs down the axon, slowed so that the eye can follow it
					for ( const t0 of pulses ) {

						const u = ( clock - t0 ) / 5;
						for ( const path of u < 1 ? [ shape.axon ] : shape.terminals ) {

							const [ x, y ] = to( ...along( path, u < 1 ? u : ( u - 1 ) * 5 ) );
							const g = ctx.createRadialGradient( x, y, 0, x, y, area.h * 0.07 );
							g.addColorStop( 0, withAlpha( P.c0, 0.95 ) );
							g.addColorStop( 1, withAlpha( P.c0, 0 ) );
							ctx.fillStyle = g;
							ctx.beginPath();
							ctx.arc( x, y, area.h * 0.07, 0, Math.PI * 2 );
							ctx.fill();

						}

					}

					const size = labelSize( 15 ), [ dx, dy ] = to( 0.16, 0.1 ), [ ax, ay ] = to( 1.4, 0.5 ), [ sx, sy ] = to( shape.soma.x, shape.soma.y + shape.soma.r );
					write( ctx, 'dendrites', dx, dy, P.c4, size );
					write( ctx, 'axon', ax, ay - area.h * 0.11, P.text, size );
					write( ctx, 'cell body', sx, sy + size * 1.2, P.text, size );
					graph.frame( ctx, { x: b.x, y: b.y + size * 0.6, w: b.w, h: b.h - size * 0.6 }, 1 );
					line( ctx, graph.box.x, graph.py( - 55 ), graph.box.x + graph.box.w, graph.py( - 55 ), withAlpha( P.c5, 0.6 ), 1, [ 5, 4 ] );
					label( ctx, 'threshold', graph.box.x + 6, graph.py( - 55 ) - size * 0.6, { color: P.c5, size: labelSize( 13 ), align: 'left', halo: 2 } );
					trace.draw( ctx, graph, 0, P.c0 );
					const firing = clock - last < Math.max( 30, gap * 1.5 ) && gap < 200;
					label( ctx, firing ? `${ Math.round( 1000 / gap ) } spikes a second` : clock - last < 30 ? 'one spike' : 'silent', graph.box.x + graph.box.w, graph.box.y - size * 2.3, { color: P.c0, size, align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'current', { label: 'Current pushed in', color: P.c4, map: ( t ) => t * 15, unmap: ( v ) => v / 15, format: ( t ) => `${ ( t * 15 ).toFixed( 1 ) } µA/cm²` } );
			return fig;

		}
	},
	{
		id: 'channels',
		title: 'Two kinds of door',
		text: 'The spike is made by two kinds of channel, which are proteins that sit across the cell\'s skin and open with the voltage, and when a push raises the voltage far enough, the <span class="naz-c1">sodium channels</span> spring open, sodium floods in because there is far more of it outside, and the voltage shoots up, which opens still more of them, until they shut themselves a moment later and the slower <span class="naz-c3">potassium channels</span> open and let potassium out, which brings the voltage back down, and the slider, which sets how hard the neuron is pushed every 40 milliseconds, shows that a push too weak to start the sodium running does nothing at all.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), cell = new Neuron(), random = seeded( 9 ), trace = new Trace( 2000, 3 );
			const graph = new Graph( { x: [ 0, 2000 ], y: [ 0, 1.05 ], across: 'the last 40 milliseconds', up: 'share of channels open', ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			const doors = [ 0.1, 0.24, 0.38, 0.52, 0.66, 0.8, 0.94 ].map( ( x, i ) => ( { x, kind: i % 2 === 0 ? 'na' : 'k' } ) );
			const crossing = [], still = [];
			for ( let i = 0; i < 110; i ++ ) still.push( { x: random(), y: random(), out: i < 70, phase: random() * 6 } );
			let clock = 0;
			trace.fill( 0, 0, 15 / 135 );
			const naOpen = () => Math.min( 1, cell.m ** 3 * cell.h / 0.3 ), kOpen = () => Math.min( 1, cell.n ** 4 / 0.6 );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.86 ),
				animated: true,
				label: 'A patch of a neuron\'s membrane with sodium and potassium channels opening during a spike, above a graph of how many of each are open',
				params: { push: 12 },
				update( f, dt ) {

					const ms = Math.min( dt, 0.05 ) * 8, steps = Math.round( ms / DT );
					for ( let i = 0; i < steps; i ++ ) {

						clock += DT;
						const t = clock % 40, input = t > 2 && t < 3 ? f.params.push : 0;
						cell.step( DT, input );
						if ( i % 2 === 0 ) trace.push( cell.m ** 3 * cell.h, cell.n ** 4, ( cell.v + 80 ) / 135 );

					}

					// ions through the open channels, as many as the current each kind carries
					for ( const d of doors ) {

						const open = d.kind === 'na' ? naOpen() : kOpen();
						if ( random() < open * 0.5 ) crossing.push( { x: d.x, t: 0, kind: d.kind } );

					}

					for ( const c of crossing ) c.t += dt * 1.4;
					while ( crossing.length && crossing[ 0 ].t > 1 ) crossing.shift();
					for ( const s of still ) s.phase += dt;

				},
				draw( f, ctx ) {

					const [ a, b ] = bands( f, narrow() ? 0.5 : 0.52 ), size = labelSize( 15 );
					const top = a.y + a.h * 0.38, low = a.y + a.h * 0.62, mid = ( top + low ) / 2, x0 = a.x + a.w * 0.04, w = a.w * 0.92;
					// the two layers of fat that the skin of a cell is made of
					const head = ( low - top ) * 0.13;
					ctx.fillStyle = '#F3E6D8';
					ctx.fillRect( x0, top, w, low - top );
					ctx.fillStyle = '#E2C9B3';
					for ( let x = x0 + head; x < x0 + w; x += head * 2.1 ) for ( const y of [ top + head, low - head ] ) {

						ctx.beginPath();
						ctx.arc( x, y, head, 0, Math.PI * 2 );
						ctx.fill();
						line( ctx, x, y + ( y < mid ? head : - head ), x, mid + ( y < mid ? - head * 0.4 : head * 0.4 ), withAlpha( P.ink, 0.25 ), 1 );

					}

					// the ions resting on each side: sodium mostly outside, potassium mostly inside
					for ( const s of still ) {

						const y = s.out ? a.y + a.h * 0.05 + s.y * ( top - a.y - a.h * 0.1 ) : low + a.h * 0.05 + s.y * ( a.y + a.h - low - a.h * 0.1 );
						const na = s.out ? s.x < 0.85 : s.x < 0.15;
						ctx.fillStyle = withAlpha( na ? P.c1 : P.c3, 0.55 );
						ctx.beginPath();
						ctx.arc( x0 + ( s.x * w + Math.sin( s.phase * 1.3 ) * 3 ), y + Math.cos( s.phase ) * 3, 2.6, 0, Math.PI * 2 );
						ctx.fill();

					}

					for ( const d of doors ) {

						const open = d.kind === 'na' ? naOpen() : kOpen(), cx = x0 + d.x * w, half = ( low - top ) * 0.22, gap = 2 + open * half * 0.9;
						const color = d.kind === 'na' ? P.c1 : P.c3;
						for ( const s of [ - 1, 1 ] ) {

							ctx.beginPath();
							ctx.roundRect( cx + s * gap / 2 - ( s < 0 ? half : 0 ), top - head * 1.2, half, low - top + head * 2.4, half * 0.45 );
							ctx.fillStyle = mix( color, '#FFFFFF', 0.35 );
							ctx.fill();
							ctx.strokeStyle = withAlpha( P.ink, 0.7 );
							ctx.lineWidth = 1.2;
							ctx.stroke();

						}

					}

					for ( const c of crossing ) {

						const cx = x0 + c.x * w, u = c.t, y = c.kind === 'na' ? top - a.h * 0.25 + u * ( low - top + a.h * 0.5 ) : low + a.h * 0.25 - u * ( low - top + a.h * 0.5 );
						ctx.fillStyle = c.kind === 'na' ? P.c1 : P.c3;
						ctx.globalAlpha = smoothstep( 0, 0.15, u ) * smoothstep( 1, 0.85, u );
						ctx.beginPath();
						ctx.arc( cx, y, 3, 0, Math.PI * 2 );
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					label( ctx, 'outside the cell', x0, a.y + size * 0.8, { color: P.text, size, align: 'left' } );
					label( ctx, 'inside', x0, a.y + a.h - size * 0.6, { color: P.text, size, align: 'left' } );
					label( ctx, `${ cell.v > 0 ? '+' : '−' }${ Math.abs( cell.v ).toFixed( 0 ) } mV inside`, x0 + w, a.y + a.h - size * 0.6, { color: P.c0, size, align: 'right' } );
					graph.frame( ctx, { x: b.x, y: b.y + size * 0.8, w: b.w, h: b.h - size * 0.8 }, 1 );
					trace.draw( ctx, graph, 2, withAlpha( P.c0, 0.7 ), 1.5 );
					trace.draw( ctx, graph, 0, P.c1 );
					trace.draw( ctx, graph, 1, P.c3 );
					label( ctx, 'sodium', graph.box.x + graph.box.w, graph.box.y - size * 2.3, { color: P.c1, size, align: 'right', halo: 0 } );
					label( ctx, 'potassium', graph.box.x + graph.box.w - size * 5, graph.box.y - size * 2.3, { color: P.c3, size, align: 'right', halo: 0 } );
					label( ctx, 'voltage', graph.box.x + graph.box.w - size * 11, graph.box.y - size * 2.3, { color: P.c0, size, align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'push', { label: 'Push every 40 ms', color: P.c1, map: ( t ) => t * 30, unmap: ( v ) => v / 30, format: ( t ) => `${ ( t * 30 ).toFixed( 0 ) } µA/cm² for 1 ms` } );
			return fig;

		}
	}
];
