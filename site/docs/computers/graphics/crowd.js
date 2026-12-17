// Many small cores: when a crowd beats a few fast workers, and how the crowd is fed.
import { Figure, label, labelSize, line, palette, smoothstep, withAlpha } from 'naz.js/explain';
import { Graph, areas, narrow, panes, wide } from '../panes.js';
import { MEMORY } from './layouts/board.js';

// a picture of 3840 by 2160 pixels with 200 sums for each
const WORK = 3840 * 2160 * 200;

// sums a second: one core working alone, and all of them together; the processor of the other article and this card
const CHIPS = [
	{ name: 'processor', cores: '4 cores', one: 3.5e9 * 2, all: 4 * 3.5e9 * 32 },
	{ name: 'graphics processor', cores: '3,584 cores', one: 1.582e9 * 2, all: 3584 * 1.582e9 * 2 }
];

/** Milliseconds for the picture when a share of the work has to be done one step after another. */
const time = ( chip, serial ) => 1000 * WORK * ( serial / chip.one + ( 1 - serial ) / chip.all );

export const figures = [
	{
		id: 'crowd-race',
		title: 'A crowd against a few',
		text: 'A desktop processor has four cores, each very fast and each able to do 32 sums at once, while this graphics processor has 3,584 slower cores, so it does about 11 trillion sums a second against the processor\'s 448 billion and finishes a picture twenty-five times sooner, but only while the work can be split, since <span class="naz-c5">a part in which every step waits for the one before</span> runs on a single core, and there the processor is more than twice as fast, so that if only one part in a hundred has to wait, the crowd is no quicker at all.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), COLORS = [ P.c3, P.c2 ];
			const graph = new Graph( { x: [ 0, 0.04 ], y: [ 0, 25 ], across: 'share of the work that must wait', up: 'milliseconds', xs: [ 0, 0.01, 0.02, 0.03, 0.04 ], xText: ( v ) => `${ Math.round( v * 100 ) }%`, ys: [ 10, 20 ] } );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.92 ),
				animated: true,
				label: 'A processor and a graphics processor painting the same picture, beside a graph of the time each needs against the share of the work that cannot be split',
				params: { serial: 0.004 },
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.48, 0.6 ), size = labelSize( 16 ), s = f.params.serial, times = CHIPS.map( ( c ) => time( c, s ) ), cycle = Math.max( ...times ) * 1.25 + 1.2, now = ( f.time * 1.6 ) % cycle; // a millisecond of the chips takes most of a second here
					for ( let k = 0; k < 2; k ++ ) {

						const chip = CHIPS[ k ], waiting = 1000 * WORK * s / chip.one, top = a.y + size * 1.6 + k * a.h / 2, h = a.h / 2 - size * 4.6, w = Math.min( a.w - 24, h * 16 / 9 ), x0 = a.x + ( a.w - w ) / 2, y0 = top + size * 1.4, cols = 32, rows = 18, cell = w / cols;
						const first = Math.min( 1, now / Math.max( waiting, 1e-6 ) ), rest = smoothstep( 0, 1, ( now - waiting ) / ( times[ k ] - waiting ) ), done = Math.floor( rest * cols * rows );
						label( ctx, `${ chip.name }, ${ chip.cores }`, a.x + a.w / 2, top, { color: COLORS[ k ], size, halo: 0 } );
						ctx.fillStyle = withAlpha( P.c5, 0.18 );
						ctx.fillRect( x0, top + size * 0.62, w, 5 );
						ctx.fillStyle = P.c5;
						ctx.fillRect( x0, top + size * 0.62, w * ( s > 0 ? first : 0 ), 5 );
						for ( let i = 0; i < cols * rows; i ++ ) {

							const x = i % cols, y = Math.floor( i / cols ), u = ( x + 0.5 ) / cols - 0.5, v = ( y + 0.5 ) / rows - 0.5, d = 1 - Math.min( 1, Math.hypot( u * 1.6, v ) * 2.2 );
							ctx.fillStyle = i < done ? `hsl(${ 205 + 60 * v }, 55%, ${ 30 + 50 * d }%)` : withAlpha( P.ink, 0.06 );
							ctx.fillRect( x0 + x * cell + 0.4, y0 + y * cell + 0.4, cell - 0.8, cell - 0.8 );

						}

						label( ctx, now >= times[ k ] ? `done in ${ times[ k ].toFixed( 1 ) } ms` : `${ now.toFixed( 1 ) } ms`, a.x + a.w / 2, y0 + h + size * 0.9, { color: now >= times[ k ] ? COLORS[ k ] : P.muted, size, halo: 0 } );

					}

					graph.frame( ctx, b, 1 );
					for ( let k = 0; k < 2; k ++ ) {

						graph.curve( ctx, ( q ) => time( CHIPS[ k ], q ), COLORS[ k ] );
						graph.point( ctx, s, times[ k ], COLORS[ k ] );

					}

					const ratio = times[ 0 ] / times[ 1 ];
					label( ctx, ratio >= 1 ? `the graphics processor is ${ ratio.toFixed( 1 ) } times quicker` : `the processor is ${ ( 1 / ratio ).toFixed( 1 ) } times quicker`, graph.box.x + size * 0.5, graph.box.y + size * 0.3, { color: P.text, size: size * 0.92, align: 'left', halo: 2 } );

				}
			} );
			fig.slider( slider, 'serial', { label: 'Share of the work in which each step must wait for the last', map: ( t ) => t * 0.04, unmap: ( v ) => v / 0.04, format: ( t ) => `${ ( t * 4 ).toFixed( 1 ) } percent`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'feeding',
		title: 'Feeding the crowd',
		text: 'Cores that do eleven trillion sums a second need their numbers just as fast, so the processor talks to each memory chip around it over its own <span class="naz-c3">32 wires</span>, each of which carries 11 billion bits a second, and with the eleven chips this card is fitted with that comes to 484 billion bytes a second, while the twelfth place on the board, and the twelfth of the processor\'s memory circuits, are left empty, which is why the card has the odd figures of 11 gigabytes on a bus 352 wires wide.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), ORDER = [ 'M9', 'M10', 'M12', 'M5', 'M6', 'M7', 'M8', 'M1', 'M2', 'M3', 'M4' ], PLACES = Object.fromEntries( MEMORY.map( ( m ) => [ m[ 0 ], m ] ) );
			let moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 1 ),
				animated: true,
				label: 'The graphics processor with the memory chips around it as they stand on the board, each joined by its own lanes, and the total rate at which they deliver',
				params: { chips: 11 },
				update( f, dt ) {

					moved += dt;

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), n = f.params.chips, k = Math.min( f.width / 125, ( f.height - size * 4.2 ) / 96 ), cx = f.width / 2, cy = size * 3.4 + ( f.height - size * 3.4 ) / 2;
					const at = ( x, y ) => [ cx + ( x - 97.7 ) * k, cy + ( y - 57.2 ) * k ];
					const [ gx, gy ] = at( 97.7, 57.2 ), side = 45 * k;
					for ( let i = 0; i < 12; i ++ ) {

						const name = i < 11 ? ORDER[ i ] : 'M11', on = i < n && i < 12, [ , x, y, turn ] = name === 'M11' ? [ 'M11', 145.2, 59.2, 0 ] : PLACES[ name ], [ mx, my ] = at( x, y ), w = ( turn ? 10.3 : 14.3 ) * k, h = ( turn ? 14.3 : 10.3 ) * k;
						// eight of the 32 lanes are drawn, each with its bits running along it
						const ex = gx + Math.max( - side / 2, Math.min( side / 2, mx - gx ) ), ey = gy + Math.max( - side / 2, Math.min( side / 2, my - gy ) );
						for ( let l = 0; l < 8; l ++ ) {

							const o = ( l - 3.5 ) * k * 0.9, horiz = Math.abs( mx - gx ) > Math.abs( my - gy ), x0 = horiz ? mx - Math.sign( mx - gx ) * w / 2 : mx + o, y0 = horiz ? my + o : my - Math.sign( my - gy ) * h / 2, x1 = horiz ? ex : ex + o, y1 = horiz ? ey + o : ey;
							line( ctx, x0, y0, x1, y1, on ? withAlpha( P.c3, 0.35 ) : withAlpha( P.ink, 0.08 ), 1.4 );
							if ( ! on ) continue;
							for ( let d = 0; d < 3; d ++ ) {

								const t = ( moved * 0.9 + d / 3 + l * 0.137 + i * 0.29 ) % 1;
								ctx.fillStyle = P.c3;
								ctx.fillRect( x0 + ( x1 - x0 ) * t - 1.5, y0 + ( y1 - y0 ) * t - 1.5, 3, 3 );

							}

						}

						ctx.beginPath();
						ctx.roundRect( mx - w / 2, my - h / 2, w, h, 3 );
						ctx.fillStyle = on ? '#3A3D3F' : P.paper;
						ctx.fill();
						ctx.lineWidth = 1.5;
						ctx.setLineDash( on ? [] : [ 4, 4 ] );
						ctx.strokeStyle = on ? '#1E1F21' : P.muted;
						ctx.stroke();
						ctx.setLineDash( [] );
						label( ctx, on ? '1 GB' : 'empty', mx, my, { color: on ? '#E8E8E8' : P.muted, size: size * 0.8, halo: 0 } );

					}

					ctx.beginPath();
					ctx.roundRect( gx - side / 2, gy - side / 2, side, side, 4 );
					ctx.fillStyle = '#1F6A63';
					ctx.fill();
					ctx.fillStyle = '#8D97AB';
					ctx.fillRect( gx - 9.7 * k, gy - 12.1 * k, 19.4 * k, 24.2 * k );
					const wires = 32 * n, rate = wires * 11 / 8;
					label( ctx, `${ n } chips × 32 wires = ${ wires } wires`, f.width / 2, size * 0.9, { color: P.text, size: size * 0.95, halo: 0 } );
					label( ctx, `× 11 billion bits a second = ${ Math.round( rate ) } GB a second, and ${ n } GB in all`, f.width / 2, size * 2.15, { color: P.text, size: size * ( narrow() ? 0.8 : 0.95 ), halo: 0 } );

				}
			} );
			fig.slider( slider, 'chips', { label: 'Memory chips fitted', map: ( t ) => 1 + Math.round( t * 11 ), unmap: ( v ) => ( v - 1 ) / 11, format: ( t ) => `${ 1 + Math.round( t * 11 ) } of 12`, color: P.c3 } );
			return fig;

		}
	}
];
