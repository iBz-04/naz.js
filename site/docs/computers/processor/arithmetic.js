// What switches can do together: add two numbers, and hold on to a result.
import { Figure, circuit, label, labelSize, line, palette, shade, withAlpha } from 'naz.js/explain';
import { narrow, wide } from '../panes.js';

const { charge, gate, lamp, transistor, wire } = circuit;

// --- an adder, gate by gate ----------------------------------------------------------

const BITS = 4, STEPS = 16, DASH = [ 4, 4 ];

/** Values of the five gates of every row, one step of gate delay after another, from the moment the inputs change. */
class Adder {

	constructor() {

		this.history = Array.from( { length: STEPS + 1 }, () => new Uint8Array( BITS * 5 ) ); // both, half, sum, pass and carry of each row
		this.settled = 0;

	}

	/** Lets the gates follow new inputs, starting from where they were `from` steps after the last change. */
	run( a, b, from ) {

		const first = this.history[ 0 ];
		first.set( this.history[ Math.min( STEPS, from ) ] );
		this.settled = 0;
		for ( let s = 1; s <= STEPS; s ++ ) {

			const p = this.history[ s - 1 ], q = this.history[ s ];
			let changed = false;
			for ( let i = 0; i < BITS; i ++ ) {

				const x = ( a >> i ) & 1, y = ( b >> i ) & 1, carry = i > 0 ? p[ i * 5 - 1 ] : 0, o = i * 5;
				q[ o ] = x & y;
				q[ o + 1 ] = x ^ y;
				q[ o + 2 ] = p[ o + 1 ] ^ carry;
				q[ o + 3 ] = p[ o + 1 ] & carry;
				q[ o + 4 ] = p[ o ] | p[ o + 3 ];
				for ( let k = 0; k < 5; k ++ ) if ( q[ o + k ] !== p[ o + k ] ) changed = true;

			}

			if ( changed ) this.settled = s;

		}

	}

}

const total = ( state ) => {

	let n = state[ BITS * 5 - 1 ] << BITS;
	for ( let i = 0; i < BITS; i ++ ) n += state[ i * 5 + 2 ] << i;
	return n;

};

export const figures = [
	{
		id: 'adder',
		title: 'Adding with switches',
		text: 'Numbers are kept as rows of switches that count one, two, four and eight, and to add two of them every row works out its own digit from three, the two it is given and the one carried over from the row above, which takes five small circuits like the one before, and because a row cannot be sure of its digit until that <span class="naz-c1">carry</span> has come, you can watch the answer settle from the top down, which is why an addition takes time.',
		controls: [ 'slider', 'slider' ],
		build( container, first, second ) {

			const P = palette(), adder = new Adder(), w = new Float64Array( 8 ), PACE = 0.34;
			let since = 10;
			adder.run( 7, 9, 0 );
			const fig = new Figure( container, {
				aspect: wide( 1.42, 0.82 ),
				animated: true,
				label: 'Four rows of logic gates adding two numbers from 0 to 15, with each wire coloured by its value',
				params: { a: 7, b: 9 },
				onParam( f, key ) {

					if ( key !== 'a' && key !== 'b' ) return;
					adder.run( f.params.a, f.params.b, Math.floor( since / PACE ) );
					since = f.playing ? 0 : 10;

				},
				update( f, dt ) {

					since += dt;

				},
				draw( f, ctx ) {

					const step = Math.min( STEPS, Math.floor( since / PACE ) ), state = adder.history[ step ], size = labelSize( 16 ), small = narrow(), head = size * 2.6, row = ( f.height - head - ( small ? 46 : 16 ) ) / BITS, W = f.width, { a, b } = f.params;
					const g = Math.min( row * 0.36, W * 0.085 ), X = [ 0.1, 0.3, 0.6, 0.8, 0.93 ].map( ( t ) => t * W ), on = [ withAlpha( P.ink, 0.22 ), shade( P.c3, 1 ) ], fill = [ P.paper, '#CFE0F3' ];
					const ink = ( v ) => v ? on[ 1 ] : on[ 0 ], put = ( v, ...p ) => {

						w.set( p );
						wire( ctx, w.subarray( 0, p.length ), v === 2 ? P.c1 : ink( v ), v ? 3 : 2 );

					};

					const done = step >= adder.settled, sum = total( state );
					label( ctx, `${ a } + ${ b } = ${ sum }`, W / 2, size * 1.1, { color: done ? P.text : P.muted, size: size * 1.25, halo: 0 } );
					label( ctx, ! done ? 'still settling' : adder.settled > 0 ? `settled after ${ adder.settled } gates` : 'settled', W - 6, size * 1.1, { color: P.muted, size: size * 0.86, align: 'right', halo: 0 } );
					for ( let i = 0; i < BITS; i ++ ) {

						const y = head + row * ( i + 0.5 ), o = i * 5, x = ( a >> i ) & 1, z = ( b >> i ) & 1, carry = i > 0 ? state[ o - 1 ] : 0, half = state[ o + 1 ], ya = y - row * 0.28, yb = y - row * 0.08, yc = y + row * 0.29, up = ( ya + yb ) / 2;
						if ( i > 0 ) line( ctx, 8, y - row / 2, W - 8, y - row / 2, withAlpha( P.ink, 0.08 ), 1 );
						label( ctx, String( 1 << i ), X[ 0 ] - size * 1.9, y, { color: P.muted, size: size * 0.86, halo: 0 } );
						const g1 = X[ 1 ] - g / 2, g2 = X[ 2 ] - g / 2, t1 = X[ 1 ] - g * 1.15, t2 = X[ 1 ] - g * 0.85;
						put( x, X[ 0 ], ya, g1, up - g * 0.24 );
						put( z, X[ 0 ], yb, g1, up + g * 0.24 );
						put( x, t1, ya + ( up - g * 0.24 - ya ) * 0.6, t1, yc - g * 0.22, g1, yc - g * 0.22 );
						put( z, t2, yb + ( up + g * 0.24 - yb ) * 0.75, t2, yc + g * 0.22, g1, yc + g * 0.22 );
						const j = X[ 2 ] - g * 1.5, c = X[ 2 ] - g * 1.05, y2 = y + row * 0.21;
						put( half, X[ 1 ] + g / 2, up, g2, up - g * 0.22 );
						put( half, j, up - g * 0.1, j, y2 - g * 0.22, g2, y2 - g * 0.22 );
						put( carry ? 2 : 0, c, y - row * 0.5, c, up + g * 0.24, g2, up + g * 0.24 );
						put( carry ? 2 : 0, c, up + g * 0.24, c, y2 + g * 0.22, g2, y2 + g * 0.22 );
						const g4 = X[ 3 ] - g / 2;
						put( state[ o + 3 ], X[ 2 ] + g / 2, y2, g4, yc - g * 0.2 );
						put( state[ o ], X[ 1 ] + g / 2, yc, X[ 2 ], yc + g * 0.5, g4, yc + g * 0.2 );
						put( state[ o + 2 ], X[ 2 ] + g / 2, up, X[ 4 ] - 10, up );
						const next = state[ o + 4 ], end = X[ 3 ] + g * 0.85;
						if ( i < BITS - 1 ) put( next ? 2 : 0, X[ 3 ] + g / 2, yc, end, yc, end, y + row * 0.5, c, y + row * 0.5 );
						else put( next ? 2 : 0, X[ 3 ] + g / 2, yc, X[ 4 ] - 10, yc );
						gate( ctx, 'xor', X[ 1 ], up, g, fill[ half ] );
						gate( ctx, 'and', X[ 1 ], yc, g, fill[ state[ o ] ] );
						gate( ctx, 'xor', X[ 2 ], up, g, fill[ state[ o + 2 ] ] );
						gate( ctx, 'and', X[ 2 ], y2, g, fill[ state[ o + 3 ] ] );
						gate( ctx, 'or', X[ 3 ], yc, g, next ? '#F3D3C0' : P.paper );
						lamp( ctx, X[ 0 ] - 7, ya, 6, x, P.c3 );
						lamp( ctx, X[ 0 ] - 7, yb, 6, z, P.c3 );
						lamp( ctx, X[ 4 ], up, 8, state[ o + 2 ], P.c2 );
						if ( i === BITS - 1 ) lamp( ctx, X[ 4 ], yc, 8, next, P.c1 );

					}

				}
			} );
			const whole = { map: ( t ) => Math.round( t * 15 ), unmap: ( v ) => v / 15, format: ( t ) => String( Math.round( t * 15 ) ), color: P.c3 };
			fig.slider( first, 'a', Object.assign( { label: 'First number' }, whole ) );
			fig.slider( second, 'b', Object.assign( { label: 'Second number' }, whole ) );
			return fig;

		}
	},
	{
		id: 'flip-flop',
		title: 'Holding on to a bit',
		text: 'Two circuits that say no, each fed by the other, hold each other up, and so a ring of two remembers whichever way it was last set, which makes it a memory for one digit, and with a switch in front of each of two such rings, opened in turn by the <span class="naz-c1">clock</span>, the output takes over <span class="naz-c3">the input</span> only at the moment the clock rises and ignores it for the rest of the time.',
		controls: [ 'segmented' ],
		build( container, inputEl ) {

			const P = palette(), N = 260, PERIOD = 2.6, waves = [ new Float32Array( N ), new Float32Array( N ), new Float32Array( N ) ], w = new Float64Array( 12 ), COLORS = [ P.c3, P.c1, P.c2 ], NAMES = [ 'input', 'clock', 'output' ];
			let first = 0, second = 0, clock = 0, moved = 0, gathered = 0, head = 0;
			const record = ( d ) => {

				waves[ 0 ][ head ] = d;
				waves[ 1 ][ head ] = clock;
				waves[ 2 ][ head ] = second;
				head = ( head + 1 ) % N;

			};

			// what happened before the figure came into view
			for ( let i = 0; i < N; i ++ ) {

				const t = i / N * 9;
				clock = t % PERIOD < PERIOD / 2 ? 1 : 0;
				const d = t > 2 && t < 5.1 ? 1 : 0;
				if ( ! clock ) first = d;
				else second = first;
				record( d );

			}

			const ring = ( ctx, x, y, r, value ) => {

				const color = value ? P.c2 : P.muted;
				ctx.beginPath();
				ctx.ellipse( x, y, r, r * 0.72, 0, 0, Math.PI * 2 );
				ctx.lineWidth = 2.5;
				ctx.strokeStyle = color;
				ctx.stroke();
				for ( let i = 0; i < 5; i ++ ) {

					const a = moved * 1.6 + i / 5 * Math.PI * 2;
					ctx.beginPath();
					ctx.arc( x + r * Math.cos( a ), y + r * 0.72 * Math.sin( a ), 2.6, 0, Math.PI * 2 );
					ctx.fillStyle = color;
					ctx.fill();

				}

				gate( ctx, 'not', x, y - r * 0.72, r * 0.62, value ? '#D3EAE2' : P.paper );
				ctx.save();
				ctx.translate( x, y + r * 0.72 );
				ctx.scale( - 1, 1 );
				gate( ctx, 'not', 0, 0, r * 0.62, value ? P.paper : '#E7E9EC' );
				ctx.restore();
				label( ctx, String( value ), x, y, { color: value ? shade( P.c2, 0.8 ) : P.muted, size: labelSize( 20 ), halo: 0 } );

			};

			const fig = new Figure( container, {
				aspect: wide( 1.5, 0.95 ),
				animated: true,
				label: 'Two rings of two inverters with a switch in front of each, and under them the input, the clock and the output over time',
				params: { input: 0 },
				update( f, dt ) {

					moved += dt;
					clock = f.time % PERIOD < PERIOD / 2 ? 1 : 0;
					if ( ! clock ) first = f.params.input;
					else second = first;
					gathered += dt;
					while ( gathered > 9 / N ) {

						gathered -= 9 / N;
						record( f.params.input );

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( 16 ), y = H * 0.27, r = Math.min( W * 0.085, H * 0.16 ), X = [ 0.08, 0.24, 0.41, 0.6, 0.77, 0.93 ].map( ( t ) => t * W ), s = r * 0.62, d = f.params.input;
					const link = ( x0, x1, v ) => {

						w.set( [ x0, y, x1, y ] );
						wire( ctx, w.subarray( 0, 4 ), v ? P.c3 : withAlpha( P.ink, 0.3 ), 2.6 );

					};

					link( X[ 0 ] + 12, X[ 1 ] - s, d );
					link( X[ 1 ] + s, X[ 2 ] - r, clock ? first : d );
					link( X[ 2 ] + r, X[ 3 ] - s, first );
					link( X[ 3 ] + s, X[ 4 ] - r, clock ? first : second );
					link( X[ 4 ] + r, X[ 5 ] - 12, second );
					for ( const [ x, open ] of [[ X[ 1 ], ! clock ], [ X[ 3 ], !! clock ]] ) {

						// each switch lies along the wire
						ctx.save();
						ctx.translate( x, y );
						ctx.rotate( - Math.PI / 2 );
						transistor( ctx, 0, 0, s, open ? 1 : 0, { low: x === X[ 1 ], color: P.c3, gate: P.c1, side: 1 } );
						ctx.restore();
						w.set( [ x, y - s * 0.9, x, H * 0.07 ] );
						wire( ctx, w.subarray( 0, 4 ), P.c1, 2.5 );

					}

					w.set( [ X[ 1 ] - r * 0.7, H * 0.07, X[ 3 ], H * 0.07 ] );
					wire( ctx, w.subarray( 0, 4 ), P.c1, 2.5 );
					if ( clock ) charge( ctx, w.subarray( 0, 4 ), moved * 50, P.c1 );
					label( ctx, clock ? 'clock high' : 'clock low', X[ 1 ] - r * 0.8, H * 0.07, { color: P.c1, size: size * 0.9, align: 'right', halo: 2 } );
					ring( ctx, X[ 2 ], y, r, first );
					ring( ctx, X[ 4 ], y, r, second );
					lamp( ctx, X[ 0 ], y, 10, d, P.c3 );
					lamp( ctx, X[ 5 ], y, 10, second, P.c2 );
					// the three signals as they went by
					const left = size * 3.6 + 56, right = W - size, top = H * 0.54, gap = ( H - top - size ) / 3;
					for ( let k = 0; k < 3; k ++ ) {

						const base = top + gap * ( k + 0.78 ), high = gap * 0.56;
						label( ctx, NAMES[ k ], left - size * 0.8, base - high / 2, { color: COLORS[ k ], size: size * 0.9, align: 'right', halo: 0 } );
						if ( k === 0 ) for ( let i = 1; i < N; i ++ ) if ( waves[ 1 ][ ( head + i ) % N ] > waves[ 1 ][ ( head + i - 1 ) % N ] ) {

							// the moments that count are those at which the clock rises
							const x = left + ( right - left ) * i / ( N - 1 );
							line( ctx, x, top + gap * 0.1, x, top + gap * 2.9, withAlpha( P.c1, 0.4 ), 1, DASH );

						}

						ctx.beginPath();
						for ( let i = 0, last = 0; i < N; i ++ ) {

							const v = waves[ k ][ ( head + i ) % N ], x = left + ( right - left ) * i / ( N - 1 );
							if ( i === 0 ) ctx.moveTo( x, base - high * v );
							else if ( v !== last ) {

								ctx.lineTo( x, base - high * last );
								ctx.lineTo( x, base - high * v );

							} else if ( i === N - 1 ) ctx.lineTo( x, base - high * v );
							last = v;

						}

						ctx.lineWidth = 2.6;
						ctx.lineJoin = 'miter';
						ctx.strokeStyle = COLORS[ k ];
						ctx.stroke();

					}

				}
			} );
			fig.segmented( inputEl, 'input', [ 'Input off', 'Input on' ], { label: 'The input' } );
			return fig;

		}
	}
];
