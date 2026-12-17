// What a processor is made of: one transistor, two that turn a signal round, and four that take a decision.
import { Group, Matrix4, Shape, Vector3 } from 'naz.js';
import { Figure, circuit, electronics, inkedMesh, label, labelSize, numeral, palette, parts, place, shade, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper } from '../microcontrollers/shared.js';
import { Graph, areas, panes, wide } from '../panes.js';

const { charge, ground, lamp, supply, transistor, wire } = circuit;

// --- the physics of one transistor ------------------------------------------------

const THRESHOLD = 0.35, SLOPE = 1.25, THERMAL = 0.0259; // volts; the last is what heat alone gives an electron at room temperature

const opened = ( v ) => Math.pow( Math.log( 1 + Math.exp( v / ( 2 * SLOPE * THERMAL ) ) ), 2 );

/**
 * Current through a transistor, from the model that runs smoothly from a leaking switch to an open one.
 *
 * @param {number} gate - Volts between the gate and the source.
 * @param {number} drain - Volts between the drain and the source.
 * @return {number} In units of the same transistor's current just at its threshold.
 */
const current = ( gate, drain ) => opened( gate - THRESHOLD ) - opened( gate - THRESHOLD - SLOPE * drain );

const FULL = current( 1, 1 );

/** Output of two transistors that pull against each other, found where the two currents are equal. */
function inverted( input ) {

	let low = 0, high = 1;
	for ( let i = 0; i < 40; i ++ ) {

		const out = ( low + high ) / 2;
		if ( current( 1 - input, 1 - out ) > current( input, out ) ) low = out;
		else high = out;

	}

	return ( low + high ) / 2;

}

const TRANSFER = new Float32Array( 201 ), THROUGH = new Float32Array( 201 );
for ( let i = 0; i <= 200; i ++ ) {

	TRANSFER[ i ] = inverted( i / 200 );
	THROUGH[ i ] = current( i / 200, TRANSFER[ i ] ) / FULL;

}

const table = ( list, t ) => {

	const k = Math.min( 199.999, Math.max( 0, t * 200 ) ), i = Math.floor( k );
	return list[ i ] + ( list[ i + 1 ] - list[ i ] ) * ( k - i );

};

// --- one transistor in nanometres ---------------------------------------------------

const FIN = { width: 8, height: 34, pitch: 60, gate: 30, reach: 92 };

/** Two fins that stand up out of the silicon, with the gate laid over them. */
function finModel() {

	const root = new Group(), ink = ( g, color, options ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, options ) ), { block, fuse } = electronics;
	const base = ink( block( 2 * FIN.reach, 130, - 46, - 18 ), '#9AA3B5' ), oxide = ink( block( 2 * FIN.reach, 130, - 18, 0 ), '#DCE6EE' );
	const fins = [], ends = [];
	for ( const y of [ - FIN.pitch / 2, FIN.pitch / 2 ] ) {

		fins.push( block( 2 * FIN.reach, FIN.width, 0, FIN.height, { y } ) );
		for ( const s of [ - 1, 1 ] ) ends.push( block( 50, 26, 8, FIN.height + 12, { corner: 7, steps: 1, x: s * ( FIN.reach - 27 ), y } ) );

	}

	// the gate goes over each fin and down both of its sides
	const outline = new Shape(), side = 62, top = FIN.height + 26, gap = 2.4;
	outline.moveTo( - side, 0.2 );
	for ( const y of [ - FIN.pitch / 2, FIN.pitch / 2 ] ) {

		const w = FIN.width / 2 + gap;
		outline.lineTo( y - w, 0.2 );
		outline.lineTo( y - w, FIN.height + gap );
		outline.lineTo( y + w, FIN.height + gap );
		outline.lineTo( y + w, 0.2 );

	}

	outline.lineTo( side, 0.2 );
	outline.lineTo( side, top );
	outline.lineTo( - side, top );
	outline.closePath();
	const stand = new Matrix4().makeBasis( new Vector3( 0, 1, 0 ), new Vector3( 0, 0, 1 ), new Vector3( 1, 0, 0 ) );
	const gate = ink( electronics.shift( parts.extrude( outline, FIN.gate ), stand ), '#D6A24A', { ghost: 0.42 } );
	root.add( base, oxide, ink( fuse( fins ), '#7F8CA8' ), ink( fuse( ends ), '#6FA98F' ), gate );
	return { root, gate };

}

// --- figures ------------------------------------------------------------------------

const volts = ( v ) => `${ v.toFixed( 2 ) } V`;

export const figures = [
	{
		id: 'one-transistor',
		title: 'One switch',
		text: 'A processor is made of one thing repeated more than a billion times, a switch called a transistor, in which two thin fins of silicon lead from one end to the other and a <span class="naz-c0">gate</span> is laid across them, and although the gate touches nothing, raising its voltage draws <span class="naz-c3">electrons</span> into the silicon under it until they can cross, so that a voltage on one wire decides whether a current flows in another.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 1.02, 0.02, 0.72 ] } ), model = finModel(), middle = new Vector3( 0, 0, 4 ), keep = keeper( model.root, middle ), two = areas(), view = { width: 0, height: 0, left: 0, top: 0 }, spot = { x: 0, y: 0, z: 0, visible: false };
			s.root.add( model.root );
			const graph = new Graph( { x: [ 0, 1 ], y: [ 0, 1.08 ], across: 'volts on the gate', up: 'current', xs: [ 0, 0.25, 0.5, 0.75, 1 ], ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			const names = columns( [[ 'gate', model.root, 0, - 56, 50, shade( P.c0, 0.85 ) ], [ 'source', model.root, - 65, 30, 46 ], [ 'drain', model.root, 65, - 30, 46 ], [ 'fin', model.root, - 24, - 30, 34 ], [ 'insulator', model.root, - 20, - 64, - 8 ]] );
			let moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.86 ),
				animated: true,
				control: s.control,
				label: 'A transistor with two silicon fins under a gate, beside a graph of the current through it against the voltage on its gate',
				params: { gate: 0.62 },
				update( f, dt ) {

					moved += dt * 46;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.56, 0.58 ), g = f.params.gate, flow = current( g, 1 ) / FULL, size = labelSize( 16 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					// electrons: those drawn under the gate by its voltage, crossing from the source to the drain
					const here = smoothstep( 0.18, 0.95, g ), count = 9;
					ctx.fillStyle = P.c3;
					for ( let fin = 0; fin < 2; fin ++ ) for ( let row = 0; row < 3; row ++ ) for ( let i = 0; i < count; i ++ ) {

						const t = ( ( moved / 120 + i / count + row * 0.21 + fin * 0.4 ) % 1 + 1 ) % 1, x = - 62 + 124 * t, under = Math.abs( x ) < FIN.gate / 2 + 6 ? here : 0.9;
						if ( Math.abs( x ) < FIN.gate / 2 + 6 && here < 0.03 ) continue;
						place( view, model.root, s.camera, x, ( fin - 0.5 ) * FIN.pitch + ( row - 1 ) * ( FIN.width / 2 + 0.4 ), row === 1 ? FIN.height + 1 : FIN.height * 0.62, spot );
						ctx.globalAlpha = Math.min( here * 1.2, under ) * smoothstep( 0, 0.08, t ) * smoothstep( 1, 0.92, t );
						ctx.beginPath();
						ctx.arc( spot.x, spot.y, 2.6, 0, Math.PI * 2 );
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					names( view, ctx, s.camera, 1 );
					graph.frame( ctx, b, 2 );
					graph.curve( ctx, ( v ) => current( v, 1 ) / FULL, P.c3 );
					graph.point( ctx, g, flow, P.c3 );
					const ratio = FULL / current( g, 1 );
					label( ctx, flow > 0.01 ? `${ numeral( flow * 100 ) }% of the full current` : `leaks 1 part in ${ Number( ratio.toPrecision( 1 ) ).toLocaleString( 'en' ) }`, b.x + size, b.y + size * 1.2, { color: P.c3, size, align: 'left', halo: 0 } );

				}
			} );
			fig.slider( slider, 'gate', { label: 'Voltage on the gate', color: P.c0, format: volts } );
			return fig;

		}
	},
	{
		id: 'inverter',
		title: 'Two switches that say no',
		text: 'Put two switches of opposite kinds in a row between the supply and ground and tie their gates together, and whenever <span class="naz-c0">the input</span> opens one it closes the other, so the output is pulled up when the input is down and down when the input is up, and because the change is so steep in the middle, a voltage that has sagged a little on its way comes out clean again, which is why a signal can pass through thousands of these without wearing out.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), graph = new Graph( { x: [ 0, 1 ], y: [ 0, 1.08 ], across: 'volts in', up: 'volts out', xs: [ 0, 0.5, 1 ], ys: [ 0.5, 1 ] } );
			const down = new Float64Array( 8 ), up = new Float64Array( 8 ), gates = new Float64Array( 8 );
			let moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.84 ),
				animated: true,
				label: 'Two transistors between the supply and ground whose output is the opposite of their input, beside a graph of output against input',
				params: { input: 0.2 },
				update( f, dt ) {

					moved += dt * 60;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.5, 0.52 ), v = f.params.input, out = table( TRANSFER, v ), size = labelSize( 16 );
					const x = a.x + a.w * 0.5, top = a.y + a.h * 0.14, low = a.y + a.h * 0.86, k = ( low - top ) / 4, mid = ( top + low ) / 2, y1 = top + k, y2 = low - k, left = x - k;
					const upper = smoothstep( THRESHOLD - 0.12, 0.9, 1 - v ), lower = smoothstep( THRESHOLD - 0.12, 0.9, v ), hot = shade( P.c0, 0.9 );
					gates.set( [ left - k * 0.55, mid, left, mid, left, y1, left, y2 ] );
					wire( ctx, gates.subarray( 0, 4 ), hot );
					ctx.beginPath();
					ctx.moveTo( left, y1 );
					ctx.lineTo( left, y2 );
					ctx.strokeStyle = hot;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					down.set( [ x, mid, x, low, x, low, x, low ] );
					wire( ctx, down.subarray( 0, 4 ) );
					up.set( [ x, top, x, mid, x + k * 1.2, mid, x + k * 1.2, mid ] );
					wire( ctx, up.subarray( 0, 6 ), P.ink );
					transistor( ctx, x, y1, k, upper, { low: true, color: P.c5, gate: hot } );
					transistor( ctx, x, y2, k, lower, { color: P.c3, gate: hot } );
					supply( ctx, x, top, '1 V', P.c5, size );
					ground( ctx, x, low, 12 );
					// what leaks straight through while both are half open
					up.set( [ x, top, x, low, 0, 0, 0, 0 ] );
					charge( ctx, up.subarray( 0, 4 ), moved * ( 0.3 + 2 * table( THROUGH, v ) ), P.c1, { alpha: smoothstep( 0.0005, 0.02, table( THROUGH, v ) ) } );
					lamp( ctx, x + k * 1.2 + 12, mid, 12, out, P.c2 );
					label( ctx, `in ${ volts( v ) }`, left - k * 0.6, mid - size * 1.1, { color: hot, size, halo: 2 } );
					label( ctx, `out ${ volts( out ) }`, x + k * 1.2 + 10, mid + size * 2, { color: shade( P.c2, 0.85 ), size, halo: 2 } );
					graph.frame( ctx, b );
					graph.curve( ctx, ( u ) => u, withAlpha( P.ink, 0.25 ), { width: 1.2, dash: [ 4, 5 ] } );
					graph.curve( ctx, ( u ) => table( TRANSFER, u ), P.c2 );
					graph.point( ctx, v, out, P.c2 );

				}
			} );
			fig.slider( slider, 'input', { label: 'Voltage of the input', color: P.c0, format: volts } );
			return fig;

		}
	},
	{
		id: 'nand',
		title: 'Four switches that decide',
		text: 'Add one more pair and the output depends on two inputs at once, because the two lower switches stand in a row and have to be open together to pull the output down, while either of the upper two can hold it up by itself, so the output is off only when both inputs are on, and this one rule, not both, is enough to build everything else a computer does.',
		controls: [ 'segmented' ],
		build( container, choice ) {

			const P = palette(), two = areas(), path = new Float64Array( 12 ), INPUTS = [[ 0, 0 ], [ 0, 1 ], [ 1, 0 ], [ 1, 1 ]], open = [ 0, 0, 0, 0 ];
			let moved = 0, level = 1;
			const draw = ( ctx, n, color, width ) => wire( ctx, path.subarray( 0, n ), color, width );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.86 ),
				animated: true,
				label: 'Four transistors joined so that the output is low only when both inputs are high, beside the table of all four cases',
				params: { case: 1 },
				update( f, dt ) {

					const [ p, q ] = INPUTS[ f.params.case ], ease = 1 - Math.exp( - dt * 9 );
					moved += dt * 60;
					for ( let i = 0; i < 4; i ++ ) open[ i ] += ( [ 1 - p, 1 - q, p, q ][ i ] - open[ i ] ) * ease;
					level += ( ( p && q ? 0 : 1 ) - level ) * ease;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.6, 0.62 ), [ p, q ] = INPUTS[ f.params.case ], size = labelSize( 16 ), on = shade( P.c0, 0.9 ), off = P.muted;
					const top = a.y + a.h * 0.13, low = a.y + a.h * 0.9, k = ( low - top ) / 6.95, x = a.x + a.w * 0.46, xl = x - k * 1.35, xr = x + k * 1.35, join = top + 2.6 * k, y1 = top + 1.3 * k, y3 = join + 1.5 * k, y4 = y3 + 1.9 * k;
					for ( const [ c, t ] of [[ xl, 0 ], [ xr, 1 ]] ) {

						path.set( [ c, top, c, join, x, join ] );
						draw( ctx, 6, P.ink );
						transistor( ctx, c, y1, k, open[ t ], { low: true, color: P.c5, gate: [ p, q ][ t ] ? on : off, side: t === 0 ? - 1 : 1 } );

					}

					path.set( [ xl, top, xr, top ] );
					draw( ctx, 4, P.c5, 3 );
					path.set( [ x, join, x, low ] );
					draw( ctx, 4, P.ink );
					path.set( [ x, join, a.x + a.w * 0.86, join ] );
					draw( ctx, 4, P.ink );
					transistor( ctx, x, y3, k * 0.95, open[ 2 ], { color: P.c3, gate: p ? on : off } );
					transistor( ctx, x, y4, k * 0.95, open[ 3 ], { color: P.c3, gate: q ? on : off } );
					ground( ctx, x, low, 12 );
					label( ctx, '1 V', x, top - size * 0.9, { color: P.c5, size, halo: 0 } );
					// the way that is open carries the output up or down
					for ( const [ c, t ] of [[ xl, 0 ], [ xr, 1 ]] ) {

						path.set( [ c, top, c, join, x, join, a.x + a.w * 0.86, join ] );
						charge( ctx, path.subarray( 0, 8 ), moved, P.c5, { alpha: open[ t ] * 0.9 } );

					}

					path.set( [ a.x + a.w * 0.86, join, x, join, x, low ] );
					charge( ctx, path.subarray( 0, 6 ), moved, P.c3, { alpha: open[ 2 ] * open[ 3 ] } );
					lamp( ctx, a.x + a.w * 0.86 + 10, join, 12, level, P.c2 );
					for ( const [ text, value, tx, ty ] of [[ 'A', p, xl - k * 1.3, y1 ], [ 'B', q, xr + k * 1.3, y1 ], [ 'A', p, x - k * 1.3, y3 ], [ 'B', q, x - k * 1.3, y4 ]] ) label( ctx, text, tx, ty, { color: value ? on : off, size: size * 1.1, halo: 2 } );

					const w = Math.min( b.w * 0.82, 230 ), x0 = b.x + ( b.w - w ) / 2, row = Math.min( size * 2.1, b.h / 6.2 ), y0 = b.y + ( b.h - row * 5 ) / 2 + row / 2;
					[ 'A', 'B', 'out' ].forEach( ( t, i ) => label( ctx, t, x0 + w * ( i + 0.5 ) / 3, y0, { color: P.text, size, halo: 0 } ) );
					for ( let i = 0; i < 4; i ++ ) {

						const y = y0 + row * ( i + 1 ), [ c, d ] = INPUTS[ i ];
						if ( i === f.params.case ) {

							ctx.fillStyle = withAlpha( P.c2, 0.16 );
							ctx.beginPath();
							ctx.roundRect( x0, y - row * 0.46, w, row * 0.92, 7 );
							ctx.fill();

						}

						label( ctx, String( c ), x0 + w / 6, y, { color: c ? on : off, size, halo: 0 } );
						label( ctx, String( d ), x0 + w / 2, y, { color: d ? on : off, size, halo: 0 } );
						label( ctx, c && d ? '0' : '1', x0 + w * 5 / 6, y, { color: c && d ? off : shade( P.c2, 0.85 ), size, halo: 0 } );

					}

				}
			} );
			fig.segmented( choice, 'case', [ 'Both off', 'B on', 'A on', 'Both on' ], { label: 'Which inputs are on' } );
			return fig;

		}
	}
];
