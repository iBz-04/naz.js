// The clock: how fast it may beat before an answer comes too late, and what each beat costs.
import { Figure, circuit, label, labelSize, line, palette, shade, smoothstep, withAlpha } from 'naz.js/explain';
import { Graph, areas, panes, wide } from '../panes.js';

const { capacitor, charge, gate, ground, supply, transistor, wire } = circuit;

const GATES = 12, PATH = 250; // picoseconds that the slowest way through takes, chosen for the figure
const tick = ( ghz ) => 1000 / ghz; // picoseconds

/** Volts a processor of this kind needs to run at a speed, a smooth curve through typical settings. */
const needed = ( ghz ) => 0.7 + 0.35 * Math.pow( Math.max( 0, ghz - 1 ) / 2.5, 1.6 );

/** Watts, from 84 at 3.5 gigahertz, the figure its maker gives. */
const power = ( ghz, volts ) => 84 * ( ghz / 3.5 ) * Math.pow( volts / needed( 3.5 ), 2 );

export const figures = [
	{
		id: 'settling',
		title: 'Beating time',
		text: 'Since every circuit needs a moment to settle, a processor works to a <span class="naz-c1">clock</span>, and on each beat a row of memories lets go of one set of digits and catches the answer that the circuits between them made of the last, so the beat may come no sooner than the slowest answer, and if you raise the speed until the signal no longer arrives in time, the memory on the right catches what was there before and the result is simply wrong.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), w = new Float64Array( 4 ), SLOW = 0.0072; // seconds of the figure for each picosecond
			let at = 0, value = 1, sent = 0, caught = 0, right = 0, wrong = 0, flash = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.75, 1.05 ),
				animated: true,
				label: 'A signal running through a row of gates between two memories while a clock beats, arriving in time or too late',
				params: { ghz: 3.5 },
				onParam() {

					right = wrong = 0;

				},
				update( f, dt ) {

					const T = tick( f.params.ghz );
					at += dt / SLOW;
					flash = Math.max( 0, flash - dt * 3 );
					while ( at >= T ) {

						at -= T;
						// an even number of gates turns the signal round and round again, so it should arrive as it left
						caught = T >= PATH ? value : sent;
						if ( caught === value ) right ++;
						else wrong ++;
						sent = value;
						value = 1 - value;
						flash = 1;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( 16 ), T = tick( f.params.ghz ), y = H * 0.3, box = Math.min( W * 0.075, 46 ), x0 = W * 0.09, x1 = W * 0.91, from = x0 + box / 2, to = x1 - box / 2, pitch = ( to - from ) / GATES, front = Math.min( 1, at / PATH ) * GATES;
					for ( let i = 0; i <= GATES; i ++ ) {

						const x = from + pitch * i, reached = front >= i, v = ( reached ? value : sent ) ^ ( i % 2 );
						w[ 0 ] = i === 0 ? from : x - pitch / 2 + pitch * 0.28;
						w[ 1 ] = w[ 3 ] = y;
						w[ 2 ] = i === GATES ? to : x + pitch / 2 - pitch * 0.28;
						wire( ctx, w, v ? P.c3 : withAlpha( P.ink, 0.28 ), v ? 3.4 : 2.4 );

					}

					for ( let i = 0; i < GATES; i ++ ) gate( ctx, 'not', from + pitch * ( i + 0.5 ), y, pitch * 0.56, front >= i && front < i + 1 ? '#F7E3A6' : P.paper );
					for ( const [ x, v, good ] of [[ x0, value, true ], [ x1, caught, right + wrong === 0 || T >= PATH ]] ) {

						ctx.beginPath();
						ctx.roundRect( x - box / 2, y - box * 0.8, box, box * 1.6, 7 );
						ctx.fillStyle = P.paper;
						ctx.fill();
						ctx.fillStyle = good ? withAlpha( P.c2, 0.16 ) : withAlpha( P.c5, 0.22 );
						ctx.fill();
						ctx.lineWidth = 2 + flash * 2;
						ctx.strokeStyle = flash > 0 ? P.c1 : P.ink;
						ctx.stroke();
						label( ctx, String( v ), x, y, { color: good ? P.text : P.c5, size: size * 1.2, halo: 0 } );

					}

					// the same moment on a line of time
					const left = W * 0.09, span = W * 0.82, scale = span / 520, base = H * 0.66, bar = Math.max( 12, H * 0.05 );
					ctx.fillStyle = withAlpha( T >= PATH ? P.c2 : P.c5, 0.2 );
					ctx.fillRect( left, base - bar, PATH * scale, bar );
					ctx.fillStyle = T >= PATH ? P.c2 : P.c5;
					ctx.fillRect( left, base - bar, Math.min( PATH, at ) * scale, bar );
					line( ctx, left, base, left + span, base, withAlpha( P.ink, 0.4 ), 1.2 );
					for ( const [ t, text ] of [[ 0, 'beat' ], [ T, 'next beat' ]] ) {

						const x = left + t * scale;
						line( ctx, x, base - bar * 2.1, x, base + bar * 0.6, P.c1, 3 );
						label( ctx, text, x, base - bar * 2.1 - size * 0.8, { color: P.c1, size: size * 0.9, halo: 2 } );

					}

					label( ctx, 'signal on its way', left + PATH * scale / 2, base + size * 1.1, { color: T >= PATH ? shade( P.c2, 0.8 ) : P.c5, size: size * 0.9, halo: 2 } );
					label( ctx, T >= PATH ? `arrives ${ Math.round( T - PATH ) } ps before the next beat` : `arrives ${ Math.round( PATH - T ) } ps too late`, W / 2, H - size * 1.3, { color: T >= PATH ? shade( P.c2, 0.8 ) : P.c5, size, halo: 0 } );
					label( ctx, `${ f.params.ghz.toFixed( 1 ) } GHz, a beat every ${ Math.round( T ) } trillionths of a second`, W / 2, size * 1.1, { color: P.c1, size, halo: 0 } );

				}
			} );
			fig.slider( slider, 'ghz', { label: 'Speed of the clock', map: ( t ) => 2 + Math.round( t * 35 ) / 10, unmap: ( v ) => ( v - 2 ) / 3.5, format: ( t ) => `${ ( 2 + t * 3.5 ).toFixed( 1 ) } gigahertz`, color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'power',
		title: 'What a beat costs',
		text: 'Every time a wire goes up it has to be filled with charge and every time it comes down that charge is thrown away as heat, so the power grows with <span class="naz-c1">the speed</span> and with the square of <span class="naz-c5">the voltage</span>, and since the circuits only settle faster when the voltage is raised as well, going a quarter faster costs close to twice the power, which is the wall that stopped the race for speed around 2005 and made four cores more sensible than one very fast one.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), graph = new Graph( { x: [ 1, 5 ], y: [ 0, 245 ], across: 'gigahertz', up: 'watts', xs: [ 1, 2, 3, 4, 5 ], ys: [ 84, 168 ] } ), path = new Float64Array( 8 );
			let beat = 0, moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.84 ),
				animated: true,
				label: 'A wire being charged and discharged on every beat, beside a graph of the power against the speed of the clock',
				params: { ghz: 3.5 },
				update( f, dt ) {

					beat = ( beat + dt * f.params.ghz * 0.22 ) % 1;
					moved += dt * 46 * f.params.ghz / 2;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.46, 0.5 ), g = f.params.ghz, v = needed( g ), w = power( g, v ), size = labelSize( 16 ), up = beat < 0.5, t = up ? beat * 2 : beat * 2 - 1, level = up ? 1 - Math.exp( - t * 6 ) : Math.exp( - t * 6 );
					const x = a.x + a.w * 0.36, top = a.y + a.h * 0.15, low = a.y + a.h * 0.84, k = ( low - top ) / 4, mid = ( top + low ) / 2, xc = a.x + a.w * 0.76;
					path.set( [ x, mid, xc, mid ] );
					wire( ctx, path.subarray( 0, 4 ) );
					path.set( [ x, top, x, low ] );
					wire( ctx, path.subarray( 0, 4 ) );
					capacitor( ctx, xc, mid, low, 18 );
					transistor( ctx, x, top + k, k, up ? 1 : 0, { low: true, color: P.c5 } );
					transistor( ctx, x, low - k, k, up ? 0 : 1, { color: P.c3 } );
					supply( ctx, x, top, `${ v.toFixed( 2 ) } V`, P.c5, size );
					ground( ctx, x, low, 12 );
					ground( ctx, xc, low, 12 );
					// the charge waiting on the wire
					const plate = ( mid + low ) / 2 - 5;
					for ( let i = 0; i < 10; i ++ ) {

						ctx.globalAlpha = smoothstep( i / 10, i / 10 + 0.12, level );
						ctx.beginPath();
						ctx.arc( xc - 13.5 + 6.75 * ( i % 5 ), plate - 6 - 7 * Math.floor( i / 5 ), 2.8, 0, Math.PI * 2 );
						ctx.fillStyle = P.c5;
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					if ( up ) path.set( [ x, top, x, mid, xc, mid, xc, plate - 14 ] );
					else path.set( [ xc, plate - 14, xc, mid, x, mid, x, low ] );
					charge( ctx, path, moved * 2, up ? P.c5 : P.c1, { alpha: Math.exp( - t * 4 ) } );
					label( ctx, up ? 'filled' : 'emptied', xc, mid - size * 1.1, { color: up ? P.c5 : P.c1, size, halo: 2 } );
					graph.frame( ctx, b, 2.2 );
					graph.curve( ctx, ( q ) => power( q, needed( 3.5 ) ), withAlpha( P.ink, 0.35 ), { width: 1.6, dash: [ 5, 5 ] } );
					graph.curve( ctx, ( q ) => power( q, needed( q ) ), P.c5 );
					graph.point( ctx, g, w, P.c5 );
					label( ctx, `${ Math.round( w ) } W at ${ g.toFixed( 1 ) } GHz`, b.x + size, b.y + size * 1.1, { color: P.c5, size: size * 1.1, align: 'left', halo: 0 } );
					label( ctx, `speed × ${ ( g / 3.5 ).toFixed( 2 ) }, voltage × ${ ( v / needed( 3.5 ) ).toFixed( 2 ) }, power × ${ ( w / 84 ).toFixed( 2 ) }`, b.x + size, b.y + size * 2.5, { color: P.text, size: size * 0.86, align: 'left', halo: 0 } );

				}
			} );
			fig.slider( slider, 'ghz', { label: 'Speed of the clock', map: ( t ) => 1 + Math.round( t * 40 ) / 10, unmap: ( q ) => ( q - 1 ) / 4, format: ( t ) => `${ ( 1 + t * 4 ).toFixed( 1 ) } gigahertz`, color: P.c1 } );
			return fig;

		}
	}
];
