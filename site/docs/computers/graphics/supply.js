// The power supply: how 12 volts become one, and why it takes seven coils.
import { Vector3 } from 'naz.js';
import { Figure, circuit, label, labelSize, palette, recolor, shade, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../panes.js';
import { CHOKES } from './layouts/board.js';
import { at, boardModel } from './model.js';

const { capacitor, charge, ground, inductance, supply, transistor, wire } = circuit;

// the coils are marked R22, 0.22 microhenries; how often the switches are worked is not published, so a common figure is taken
const IN = 12, L = 0.22e-6, HERTZ = 300e3, PERIOD = 1 / HERTZ, LOAD = 240; // amperes the processor can draw at full power, from 250 watts at about one volt

/** Current in one coil, at a fraction of its period, around its share of the load. */
function coil( t, duty, share ) {

	const out = duty * IN, rise = ( IN - out ) * duty * PERIOD / L, k = ( ( t % 1 ) + 1 ) % 1;
	return share - rise / 2 + ( k < duty ? rise * k / duty : rise * ( 1 - ( k - duty ) / ( 1 - duty ) ) );

}

export const figures = [
	{
		id: 'buck',
		title: 'Twelve volts into one',
		text: 'The processor runs at about one volt and the supply delivers twelve, so a pair of switches connects a coil to the twelve volts for a twelfth of the time and to ground for the rest, three hundred thousand times a second, and since a coil resists any change in the current through it, the current only <span class="naz-c1">rises</span> and <span class="naz-c3">falls</span> a little while the switching goes on, and what reaches the processor is the twelve volts averaged over the cycle, which is set by how long the upper switch stays closed.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), path = new Float64Array( 12 ), samples = new Float32Array( 241 );
			const graph = new Graph( { x: [ 0, 3 ], y: [ 0, 60 ], across: 'microseconds', up: 'amperes in the coil', xs: [ 0, 1, 2, 3 ], xText: ( v ) => String( Math.round( v * PERIOD * 1e7 ) / 10 ), ys: [ 20, 40 ] } );
			let phase = 0, moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.84 ),
				animated: true,
				label: 'A pair of switches feeding a coil from 12 volts, beside the current in the coil over three cycles',
				params: { duty: 1 / 12 },
				update( f, dt ) {

					phase = ( phase + dt * 0.45 ) % 3;
					moved += dt * 40;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.52, 0.55 ), size = labelSize( 16 ), d = f.params.duty, out = d * IN, k = phase % 1, high = k < d, share = LOAD / 7;
					const x = a.x + a.w * 0.24, top = a.y + a.h * 0.13, low = a.y + a.h * 0.86, h = ( low - top ) / 4, mid = ( top + low ) / 2, x1 = a.x + a.w * 0.62, x2 = a.x + a.w * 0.82;
					path.set( [ x, top, x, low ] );
					wire( ctx, path.subarray( 0, 4 ) );
					transistor( ctx, x, top + h, h, high ? 1 : 0, { color: P.c5 } );
					transistor( ctx, x, low - h, h, high ? 0 : 1, { color: P.c3 } );
					supply( ctx, x, top, '12 V', P.c5, size );
					ground( ctx, x, low, 12 );
					inductance( ctx, x, mid, x1, 4, shade( P.c4, 0.8 ) );
					path.set( [ x1, mid, x2 + 20, mid ] );
					wire( ctx, path.subarray( 0, 4 ) );
					capacitor( ctx, x1, mid, low, 16 );
					ground( ctx, x1, low, 12 );
					path.set( [ x2, mid, x2, low ] );
					wire( ctx, path.subarray( 0, 4 ), P.muted );
					ctx.fillStyle = withAlpha( P.c2, 0.18 );
					ctx.beginPath();
					ctx.roundRect( x2 - 14, mid + ( low - mid ) * 0.28, 28, ( low - mid ) * 0.44, 5 );
					ctx.fill();
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 1.5;
					ctx.stroke();
					label( ctx, 'processor', x2, mid + ( low - mid ) * 0.5, { color: shade( P.c2, 0.8 ), size: size * 0.75, halo: 2 } );
					// the current comes from the supply while the upper switch is closed and from ground while the lower one is
					if ( high ) path.set( [ x, top, x, mid, x1, mid, x2, mid ] );
					else path.set( [ x, low, x, mid, x1, mid, x2, mid ] );
					charge( ctx, path.subarray( 0, 8 ), moved * 1.5, high ? P.c1 : P.c3 );
					label( ctx, `${ out.toFixed( 2 ) } V`, x2, mid - size * 1.2, { color: P.text, size, halo: 2 } );
					graph.frame( ctx, b, 1.4 );
					for ( let i = 0; i <= 240; i ++ ) samples[ i ] = coil( i / 80, d, share );
					graph.curve( ctx, ( t ) => samples[ Math.round( t * 80 ) ], withAlpha( P.c4, 0.85 ), { steps: 240 } );
					const now = coil( phase, d, share );
					graph.point( ctx, phase, now, high ? P.c1 : P.c3 );
					label( ctx, `${ now.toFixed( 1 ) } A, up and down by ${ ( ( IN - out ) * d * PERIOD / L ).toFixed( 1 ) }`, b.x, b.y - size * 1.9, { color: high ? P.c1 : P.c3, size: size * 0.92, align: 'left', halo: 0 } );

				}
			} );
			fig.slider( slider, 'duty', { label: 'Share of the time the upper switch is closed', map: ( t ) => 0.04 + t * 0.12, unmap: ( v ) => ( v - 0.04 ) / 0.12, format: ( t ) => `${ ( ( 0.04 + t * 0.12 ) * 100 ).toFixed( 1 ) } percent, ${ ( ( 0.04 + t * 0.12 ) * IN ).toFixed( 2 ) } volts`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'phases',
		title: 'Seven coils taking turns',
		text: 'One coil could not carry the 240 amperes the processor draws at full power, so the card has seven, each with its own pair of switches, and they are worked in turn, each a seventh of a cycle after the one before, so that while one coil\'s current rises another\'s falls, and their <span class="naz-c2">sum</span> ripples far less than any of them, which the processor needs because its voltage may hardly move however quickly its load changes.',
		controls: [ 'segmented' ],
		build( container, countEl ) {

			const P = palette(), two = areas(), COUNTS = [ 1, 2, 4, 7 ], names = CHOKES.map( ( c ) => c[ 0 ] ), board = boardModel( names ), s = stage( { euler: [ - 0.5, 0, 0 ], drag: false } ), centre = new Vector3( ...at( 172, 52 ), 0 );
			s.root.add( board.root );
			const keep = keeper( board.root, centre ), view = { width: 0, height: 0 }, plain = '#8C8480', meshes = names.map( ( n ) => board.parts.get( n ).userData.materials.grey ), sum = new Float32Array( 361 );
			const graph = new Graph( { x: [ 0, 2 ], y: [ 0, 340 ], across: 'cycles', up: 'amperes', xs: [ 0, 1, 2 ], ys: [ 120, 240 ] } );
			let phase = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.95 ),
				animated: true,
				label: 'The seven coils of the power supply on the board, lit as each one is fed, beside the current of each coil and their sum',
				params: { count: 3 },
				update( f, dt ) {

					phase = ( phase + dt * 0.35 ) % 2;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.36, 0.42 ), n = COUNTS[ f.params.count ], d = 1 / 12, share = LOAD / n, size = labelSize( 16 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, Math.min( keep( view, 0 ), narrow() ? 60 : 52 ), centre );
					for ( let i = 0; i < 7; i ++ ) {

						const fed = i < n && ( ( phase - i / n ) % 1 + 1 ) % 1 < d * 1.8;
						recolor( meshes[ i ], i >= n ? '#C9C7C4' : fed ? P.c1 : plain );

					}

					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					graph.frame( ctx, b, 1.4 );
					let high = 0, lowest = Infinity;
					for ( let i = 0; i <= 360; i ++ ) {

						let total = 0;
						for ( let k = 0; k < n; k ++ ) total += coil( i / 180 - k / n, d, share );
						sum[ i ] = total;
						high = Math.max( high, total );
						lowest = Math.min( lowest, total );

					}

					for ( let k = 0; k < Math.min( n, 7 ); k ++ ) graph.curve( ctx, ( t ) => coil( t - k / n, d, share ), withAlpha( P.c4, 0.55 ), { width: 1.2, steps: 360 } );
					graph.curve( ctx, ( t ) => sum[ Math.round( t * 180 ) ], P.c2, { steps: 360 } );
					graph.point( ctx, phase, sum[ Math.round( phase * 180 ) ], P.c2 );
					label( ctx, `total ${ LOAD } A, rippling by ${ ( high - lowest ).toFixed( 1 ) } A`, graph.box.x + graph.box.w, graph.box.y + size * 0.6, { color: shade( P.c2, 0.8 ), size: size * 0.92, align: 'right', halo: 0 } );

				}
			} );
			fig.segmented( countEl, 'count', [ 'One coil', 'Two', 'Four', 'Seven' ], { label: 'How many coils share the current' } );
			return fig;

		}
	}
];
