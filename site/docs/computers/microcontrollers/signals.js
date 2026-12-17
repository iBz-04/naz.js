// Talking to the world: reading a voltage, keeping time, and sending a letter down one wire.
import { Figure, label, labelSize, line, palette, shade, withAlpha } from 'naz.js/explain';
import { narrow, wide } from '../panes.js';

const DASH = [ 5, 5 ];

export const figures = [
	{
		id: 'uno-adc',
		title: 'Reading a voltage',
		text: 'To turn a voltage into a number the chip plays a game of higher or lower against itself, in which it makes <span class="naz-c3">a guess</span> of half the range, compares it with the voltage and keeps the top bit if the guess is not too high and drops it if it is, then halves the step and goes on, so that ten comparisons, each a little over seven millionths of a second long, give a number from 0 to 1,023, and each step of it is five volts divided into 1,024 parts, a little under five thousandths of a volt.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), guesses = new Uint16Array( 11 );
			let shown = 0;
			const convert = ( v ) => {

				let code = 0;
				for ( let bit = 9; bit >= 0; bit -- ) {

					const trial = code | ( 1 << bit );
					guesses[ 9 - bit ] = trial;
					if ( v * 1024 / 5 >= trial ) code = trial;

				}

				guesses[ 10 ] = code;
				return code;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.95 ),
				animated: true,
				label: 'Ten guesses that close in on a voltage one bit at a time, with the bits of the result filled in as they are decided',
				params: { volts: 3.3 },
				onParam() {

					shown = 0;

				},
				update( f, dt ) {

					shown = Math.min( 12.5, shown + dt * 1.6 );
					if ( shown >= 12.5 ) shown = 0;

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), v = f.params.volts, code = convert( v ), steps = Math.min( 10, Math.floor( shown ) ), left = 72, right = f.width - 14, top = size * 2.6, bottom = f.height - size * ( small ? 5.6 : 4.4 ), py = ( n ) => bottom - ( bottom - top ) * n / 1024;
					line( ctx, left, py( v * 1024 / 5 ), right, py( v * 1024 / 5 ), P.c1, 2.5 );
					label( ctx, `${ v.toFixed( 2 ) } V`, left - 8, py( v * 1024 / 5 ), { color: P.c1, size, align: 'right', halo: 0 } );
					for ( const n of [ 0, 512, 1023 ] ) label( ctx, String( n ), left - 8, py( n ), { color: P.muted, size: size * 0.8, align: 'right', halo: 0, weight: 400 } );
					const dx = ( right - left ) / 10;
					ctx.beginPath();
					for ( let i = 0; i < steps; i ++ ) {

						const y = py( guesses[ i ] );
						i === 0 ? ctx.moveTo( left, y ) : ctx.lineTo( left + dx * i, y );
						ctx.lineTo( left + dx * ( i + 1 ), y );

					}

					ctx.lineWidth = 2.5;
					ctx.lineJoin = 'miter';
					ctx.strokeStyle = P.c3;
					ctx.stroke();
					for ( let i = 0; i < steps; i ++ ) {

						const kept = v * 1024 / 5 >= guesses[ i ];
						label( ctx, kept ? 'keep' : 'drop', left + dx * ( i + 0.5 ), py( guesses[ i ] ) + ( kept ? size * 0.9 : - size * 0.9 ), { color: kept ? shade( P.c2, 0.8 ) : P.c5, size: size * ( small ? 0.62 : 0.78 ), halo: 2 } );

					}

					// the ten bits, from the top one down
					const bw = Math.min( 34, ( f.width - 90 ) / 10 ), bx = ( f.width - bw * 10 ) / 2, by = f.height - size * ( small ? 3.6 : 2.3 );
					for ( let i = 0; i < 10; i ++ ) {

						const decided = i < steps, bit = ( code >> ( 9 - i ) ) & 1;
						ctx.fillStyle = ! decided ? withAlpha( P.ink, 0.06 ) : bit ? withAlpha( P.c3, 0.85 ) : withAlpha( P.c3, 0.14 );
						ctx.fillRect( bx + i * bw + 1.5, by - bw / 2, bw - 3, bw * 0.9 );
						label( ctx, decided ? String( bit ) : '', bx + ( i + 0.5 ) * bw, by - bw * 0.05, { color: bit ? P.paper : P.c3, size, halo: 0 } );

					}

					label( ctx, steps === 10 ? `${ code }, which means ${ ( code * 5 / 1024 ).toFixed( 3 ) } V` : `${ steps } of 10 bits decided`, f.width / 2, size * 0.95, { color: P.text, size: size * 1.05, halo: 0 } );

				}
			} );
			fig.slider( slider, 'volts', { label: 'The voltage on the input', map: ( t ) => Math.round( t * 500 ) / 100, unmap: ( v ) => v / 5, format: ( t ) => `${ ( Math.round( t * 500 ) / 100 ).toFixed( 2 ) } volts`, color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'uno-clock',
		title: 'Counting the crystal',
		text: 'Every bit of timing on the board comes from the <span class="naz-c0">crystal</span>, which beats sixteen million times a second, and to get a second out of it the chip passes the beats through a divider that lets one in every 1,024 through, to a <span class="naz-c3">counter</span> that the program has told to start again after 15,625 counts, since sixteen million divided by 1,024 is exactly that, so the light here changes once every real second, counted the way the chip counts it.',
		controls: [],
		build( container ) {

			const P = palette();
			return new Figure( container, {
				aspect: wide( 2, 1.05 ),
				animated: true,
				label: 'The number of beats of the crystal, the divider and the counter that turn them into seconds, and a light that changes once a second',
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), beats = Math.floor( f.time * 16e6 ), divider = beats % 1024, ticks = Math.floor( beats / 1024 ), counter = ticks % 15625, seconds = Math.floor( ticks / 15625 );
					const stages = [[ 'crystal', beats.toLocaleString( 'en' ), 'beats', P.c0, 1 ], [ 'divider', String( divider ), 'of 1,024', P.c4, divider / 1024 ], [ 'counter', counter.toLocaleString( 'en' ), 'of 15,625', P.c3, counter / 15625 ], [ 'seconds', String( seconds ), '', P.c2, 1 ]];
					const col = f.width / ( small ? 2 : 4 ), rowH = small ? ( f.height - size ) / 2 : f.height;
					stages.forEach( ( [ name, value, of, color, fill ], i ) => {

						const cx = col * ( small ? i % 2 : i ) + col / 2, cy = ( small ? Math.floor( i / 2 ) * rowH : 0 ) + rowH * 0.46, w = col * 0.8, h = Math.min( rowH * 0.42, 70 );
						ctx.fillStyle = withAlpha( color, 0.1 );
						ctx.beginPath();
						ctx.roundRect( cx - w / 2, cy - h / 2, w, h, 9 );
						ctx.fill();
						ctx.fillStyle = withAlpha( color, 0.32 );
						ctx.beginPath();
						ctx.roundRect( cx - w / 2, cy - h / 2, w * fill, h, 9 );
						ctx.fill();
						label( ctx, value, cx, cy, { color: shade( color, 0.65 ), size: size * ( i === 0 ? 1 : 1.25 ), halo: 0 } );
						label( ctx, name, cx, cy - h / 2 - size * 0.8, { color: shade( color, 0.75 ), size, halo: 0 } );
						if ( of ) label( ctx, of, cx, cy + h / 2 + size * 0.8, { color: P.muted, size: size * 0.82, halo: 0, weight: 400 } );
						if ( i < 3 && ! small ) label( ctx, '→', cx + col / 2, cy, { color: P.muted, size: size * 1.4, halo: 0 } );

					} );
					// the light the program toggles when the counter starts again
					const on = seconds % 2 === 0, lx = small ? col * 1.5 : col * 3.5, ly = small ? rowH * 1.46 + Math.min( rowH * 0.42, 70 ) / 2 + size * 2.3 : f.height * 0.46 + Math.min( f.height * 0.42, 70 ) / 2 + size * 2.4;
					ctx.globalAlpha = on ? 1 : 0.25;
					ctx.fillStyle = '#F2B730';
					ctx.beginPath();
					ctx.arc( lx, ly, 8, 0, Math.PI * 2 );
					ctx.fill();
					ctx.globalAlpha = 1;

				}
			} );

		}
	},
	{
		id: 'uno-serial',
		title: 'A letter down one wire',
		text: 'When the board sends text to a computer it uses a single wire, held high while nothing is sent, and each letter goes as a <span class="naz-c5">start bit</span> that pulls the wire low, eight bits of the number that stands for the letter, the lowest first, and a stop bit, each lasting a fixed time agreed on both sides, here 1/9,600 of a second, and the receiver, which has no clock in common with the sender, starts timing at the start bit and reads <span class="naz-c3">in the middle of each bit</span>, so that its own clock may be off by a few percent before its last reading slips into the wrong bit and the letter comes out wrong.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), TEXT = 'Uno', BITS = 10;
			let letter = 0, timer = 0;
			const frame = ( code ) => [ 0, ...Array.from( { length: 8 }, ( _, i ) => ( code >> i ) & 1 ), 1 ];
			const fig = new Figure( container, {
				aspect: wide( 1.8, 0.95 ),
				animated: true,
				label: 'One letter as the voltage on a serial wire over time, with the moments at which the receiver reads it, and the letter it reads',
				params: { error: 0 },
				update( f, dt ) {

					timer += dt;
					if ( timer > 2.6 ) {

						timer = 0;
						letter = ( letter + 1 ) % TEXT.length;

					}

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), code = TEXT.charCodeAt( letter ), bits = frame( code ), left = small ? 20 : 40, right = f.width - ( small ? 14 : 40 ), w = ( right - left ) / ( BITS + 1 ), high = size * 3.2, low = f.height * 0.56, scale = 1 + f.params.error;
					// the wire, idle before and after
					ctx.beginPath();
					ctx.moveTo( left - 30, high );
					ctx.lineTo( left, high );
					for ( let i = 0; i < BITS; i ++ ) {

						const y = bits[ i ] ? high : low;
						ctx.lineTo( left + w * i, y );
						ctx.lineTo( left + w * ( i + 1 ), y );

					}

					ctx.lineTo( right + 30, high );
					ctx.lineJoin = 'miter';
					ctx.lineWidth = 3;
					ctx.strokeStyle = P.ink;
					ctx.stroke();
					for ( let i = 0; i < BITS; i ++ ) {

						const name = i === 0 ? 'start' : i === 9 ? 'stop' : String( bits[ i ] );
						label( ctx, name, left + w * ( i + 0.5 ), low + size * 1.1, { color: i === 0 ? P.c5 : P.muted, size: size * ( small ? 0.7 : 0.86 ), halo: 0 } );

					}

					// the receiver's readings, timed by its own clock from the falling edge
					let read = 0, broken = false;
					const shown = Math.min( BITS, Math.floor( timer / 0.2 ) );
					for ( let i = 0; i < BITS; i ++ ) {

						const t = ( i + 0.5 ) * scale, x = left + w * t, at = Math.floor( t ), value = at < BITS ? bits[ at ] : 1, wrong = at !== i;
						if ( i >= 1 && i <= 8 ) read |= value << ( i - 1 );
						if ( wrong ) broken = true;
						if ( i >= shown ) continue;
						line( ctx, x, high - size * 0.9, x, low + size * 0.2, wrong ? P.c5 : withAlpha( P.c3, 0.7 ), wrong ? 2 : 1.5, DASH );
						ctx.fillStyle = wrong ? P.c5 : P.c3;
						ctx.beginPath();
						ctx.arc( x, value ? high : low, 5, 0, Math.PI * 2 );
						ctx.fill();

					}

					const got = String.fromCharCode( read ), ok = read === code;
					label( ctx, `sent "${ TEXT[ letter ] }" as ${ code }, read ${ shown >= BITS ? `"${ /[ -~]/.test( got ) ? got : '?' }" as ${ read }` : '…' }`, f.width / 2, f.height - size * 2.1, { color: shown >= BITS && ! ok ? P.c5 : P.text, size: size * 1.05, halo: 0 } );
					label( ctx, broken ? 'a reading has slipped into the next bit' : 'every reading falls inside its bit', f.width / 2, f.height - size * 0.8, { color: broken ? P.c5 : P.muted, size: size * 0.86, halo: 0 } );

				}
			} );
			fig.slider( slider, 'error', { label: 'How far the receiver\'s clock is off', map: ( t ) => ( t - 0.5 ) * 0.16, unmap: ( v ) => v / 0.16 + 0.5, format: ( t ) => `${ ( ( t - 0.5 ) * 16 ).toFixed( 1 ) } percent`, color: P.c3 } );
			return fig;

		}
	}
];
