// The Uno at work: its program stepped through one instruction at a time, the current it sends to a light, and how it dims one.
import { Figure, circuit, label, labelSize, line, numeral, palette, shade, withAlpha } from 'naz.js/explain';
import { Graph, areas, narrow, panes, wide } from '../panes.js';

const { charge, ground, lamp, resistor, wire } = circuit;

// --- a small part of the microcontroller's instruction set ----------------------------------

const DDRB = 0x04, PORTB = 0x05, LED = 5; // the light marked L hangs on bit 5 of port B

/** The words of a program that blinks the light, as the chip's flash memory holds them, with the text an assembler reads. */
const PROGRAM = [
	[ 0x9A25, 'sbi  DDRB, 5', 'make the pin an output' ],
	[ 0x9A2D, 'sbi  PORTB, 5', 'light on' ],
	[ 0xD003, 'rcall wait', 'go and wait' ],
	[ 0x982D, 'cbi  PORTB, 5', 'light off' ],
	[ 0xD001, 'rcall wait', 'go and wait' ],
	[ 0xCFFB, 'rjmp .-10', 'back to light on' ],
	[ 0xE083, 'ldi  r24, 3', 'count to wait' ],
	[ 0x958A, 'dec  r24', 'one less' ],
	[ 0xF7F1, 'brne .-4', 'again unless zero' ],
	[ 0x9508, 'ret', 'back to the caller' ]
];

/** Decodes and runs the instruction at the program counter, as the chip does, from its bits alone. */
class Chip {

	constructor() {

		this.reset();

	}

	reset() {

		this.pc = 0;
		this.r24 = 0;
		this.zero = false;
		this.io = new Uint8Array( 64 );
		this.stack = [];
		this.cycles = 0;
		this.last = 0;

	}

	step() {

		const word = PROGRAM[ this.pc ][ 0 ], at = this.pc;
		let next = this.pc + 1, cycles = 1;
		if ( ( word & 0xFD00 ) === 0x9800 ) {

			// sbi and cbi: 1001 10s0 AAAA Abbb
			const a = ( word >> 3 ) & 31, b = word & 7;
			this.io[ a ] = word & 0x0200 ? this.io[ a ] | ( 1 << b ) : this.io[ a ] & ~ ( 1 << b );
			cycles = 2;

		} else if ( ( word & 0xF000 ) === 0xE000 ) {

			this.r24 = ( ( word >> 4 ) & 0xF0 ) | ( word & 0x0F ); // ldi: 1110 KKKK dddd KKKK

		} else if ( ( word & 0xFE0F ) === 0x940A ) {

			this.r24 = ( this.r24 + 255 ) & 255; // dec
			this.zero = this.r24 === 0;

		} else if ( ( word & 0xFC07 ) === 0xF401 ) {

			// brne: 1111 01kk kkkk k001, a jump of k words that may run backwards
			if ( ! this.zero ) {

				next = this.pc + 1 + ( ( ( word >> 3 ) & 0x7F ) << 25 >> 25 );
				cycles = 2;

			}

		} else if ( ( word & 0xF000 ) === 0xD000 ) {

			this.stack.push( this.pc + 1 );
			next = this.pc + 1 + ( ( word & 0xFFF ) << 20 >> 20 );
			cycles = 3;

		} else if ( ( word & 0xF000 ) === 0xC000 ) {

			next = this.pc + 1 + ( ( word & 0xFFF ) << 20 >> 20 );
			cycles = 2;

		} else if ( word === 0x9508 ) {

			next = this.stack.pop();
			cycles = 4;

		}

		this.pc = next;
		this.cycles += cycles;
		this.last = at;
		return cycles;

	}

}

// --- a light-emitting diode and its resistor -------------------------------------------------

const SUPPLY = 5, PIN = 40; // volts, and the ohms of the pin itself, from its drop of about 0.8 volt at 20 milliamperes
const SLOPE = 2 * 0.02585, SATURATION = 0.02 / Math.exp( 2 / SLOPE ); // a red light that drops 2 volts at 20 milliamperes

const diode = ( v ) => SATURATION * ( Math.exp( v / SLOPE ) - 1 );

/** Volts across the light, where the current through it and through the resistors are equal. */
function across( ohms ) {

	let low = 0, high = SUPPLY;
	for ( let i = 0; i < 50; i ++ ) {

		const v = ( low + high ) / 2;
		if ( diode( v ) > ( SUPPLY - v ) / ( ohms + PIN ) ) high = v;
		else low = v;

	}

	return ( low + high ) / 2;

}

const ohmsText = ( r ) => r >= 1000 ? `${ Number( ( r / 1000 ).toPrecision( 2 ) ) } kΩ` : `${ Math.round( r ) } Ω`;

export const figures = [
	{
		id: 'uno-program',
		title: 'The program, one step at a time',
		text: 'This is a complete program that blinks the light, as the chip holds it in its memory, where every instruction is one number of sixteen bits whose pattern says what to do and to what, and the processor <span class="naz-c3">fetches</span> the number the program counter points at, works out from its bits alone which instruction it is, carries it out and moves on, here a few times a second instead of sixteen million.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), chip = new Chip();
			let carried = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.78 ),
				animated: true,
				resettable: true,
				label: 'A program of ten instructions with the one being carried out marked, beside the registers of the processor and the light it switches',
				params: { rate: 2 },
				reset: () => chip.reset(),
				update( f, dt ) {

					carried += dt * f.params.rate;
					while ( carried >= 1 ) {

						carried -= 1;
						chip.step();

					}

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), row = Math.min( size * 1.75, ( f.height - size * 1.2 ) / PROGRAM.length ), x0 = 8, mono = `500 ${ size * ( small ? 0.78 : 0.9 ) }px "IBM Plex Mono", Menlo, monospace`, wordX = small ? x0 + 46 : x0 + 58, codeX = small ? wordX + 52 : wordX + 70;
					ctx.font = mono;
					for ( let i = 0; i < PROGRAM.length; i ++ ) {

						const y = size * 0.6 + row * ( i + 0.5 ), here = i === chip.pc, [ word, text, note ] = PROGRAM[ i ];
						if ( here ) {

							ctx.fillStyle = withAlpha( P.c3, 0.16 );
							ctx.beginPath();
							ctx.roundRect( 2, y - row * 0.46, ( small ? f.width : f.width * 0.66 ) - 4, row * 0.92, 6 );
							ctx.fill();

						}

						ctx.textBaseline = 'middle';
						ctx.textAlign = 'left';
						ctx.fillStyle = here ? shade( P.c3, 0.7 ) : P.muted;
						ctx.fillText( `${ i * 2 }`.padStart( 2, '0' ), x0, y );
						ctx.fillStyle = here ? P.c3 : P.text;
						ctx.fillText( word.toString( 16 ).toUpperCase().padStart( 4, '0' ), wordX, y );
						ctx.fillStyle = here ? P.ink : P.text;
						ctx.fillText( text, codeX, y );
						if ( ! small ) label( ctx, note, codeX + 150, y, { color: P.muted, size: size * 0.82, align: 'left', halo: 0, weight: 400 } );

					}

					// the processor's state, at the right or underneath
					const port = chip.io[ PORTB ], on = ( ( port >> LED ) & 1 ) && ( chip.io[ DDRB ] >> LED ) & 1, bx = small ? f.width * 0.5 : f.width * 0.84, by = small ? f.height - size * 2 : f.height * 0.18, step = size * 1.5;
					const lines = [[ 'program counter', String( chip.pc * 2 ) ], [ 'r24', String( chip.r24 ) ], [ 'zero flag', chip.zero ? '1' : '0' ], [ 'return to', chip.stack.length ? String( chip.stack[ chip.stack.length - 1 ] * 2 ) : '—' ], [ 'clock cycles', String( chip.cycles ) ]];
					if ( ! small ) lines.forEach( ( [ name, value ], i ) => {

						label( ctx, name, bx - 8, by + step * i, { color: P.muted, size: size * 0.86, align: 'right', halo: 0, weight: 400 } );
						label( ctx, value, bx + 8, by + step * i, { color: P.text, size: size * 0.95, align: 'left', halo: 0 } );

					} );
					else label( ctx, `counter ${ chip.pc * 2 }, r24 = ${ chip.r24 }, ${ chip.cycles } cycles`, f.width / 2, f.height - size * 0.8, { color: P.text, size: size * 0.86, halo: 0 } );
					lamp( ctx, small ? f.width - 26 : bx, small ? size * 1.2 + row * 1.5 : by + step * 6.3, small ? 13 : 18, on ? 1 : 0, '#F2B730' );
					if ( ! small ) label( ctx, 'L', bx, by + step * 6.3 + size * 1.9, { color: P.muted, size: size * 0.86, halo: 0 } );

				}
			} );
			fig.slider( slider, 'rate', { label: 'Instructions a second', map: ( t ) => 0.5 + Math.round( t * 19 ) / 2, unmap: ( v ) => ( v - 0.5 ) / 9.5, format: ( t ) => `${ numeral( 0.5 + Math.round( t * 19 ) / 2, 1 ) } instructions a second, against 16 million on the chip`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'uno-resistor',
		title: 'How much current a light takes',
		text: 'A light-emitting diode lets almost no current through until the voltage across it reaches about two volts, and then lets through more than any pin can give, so it is always fed through a <span class="naz-c1">resistor</span>, and the current settles where the line of the resistor crosses the curve of the light, which you can move by changing the resistor, and below about 35 ohms the current passes the 40 milliamperes that the maker gives as the most a pin can stand.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), path = new Float64Array( 12 ), graph = new Graph( { x: [ 0, 5 ], y: [ 0, 60 ], across: 'volts across the light', up: 'milliamperes', xs: [ 0, 1, 2, 3, 4, 5 ], ys: [ 20, 40 ] } );
			let moved = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.84 ),
				animated: true,
				label: 'A pin of the microcontroller feeding a light through a resistor, beside the curve of the light and the line of the resistor that meet where the current settles',
				params: { ohms: 1000 },
				update( f, dt ) {

					moved += dt * 60;

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.45, 0.5 ), size = labelSize( 16 ), r = f.params.ohms, v = across( r ), amps = diode( v ), glow = Math.min( 1, Math.sqrt( amps / 0.02 ) ), over = amps > 0.04;
					const x = a.x + a.w * 0.4, top = a.y + a.h * 0.16, low = a.y + a.h * 0.86, k = ( low - top ) / 3;
					path.set( [ x, top, x, top + k * 1.15 ] );
					wire( ctx, path.subarray( 0, 4 ) );
					resistor( ctx, x, top + k * 0.15, x, top + k * 1.3, 10, P.c1 );
					path.set( [ x, top + k * 1.3, x, top + k * 1.85 ] );
					wire( ctx, path.subarray( 0, 4 ) );
					lamp( ctx, x, top + k * 2.05, 15, glow, '#E5484D' );
					path.set( [ x, top + k * 2.25, x, low ] );
					wire( ctx, path.subarray( 0, 4 ) );
					ground( ctx, x, low, 12 );
					label( ctx, 'pin 13, 5 V', x, top - size * 0.8, { color: P.c5, size, halo: 0 } );
					label( ctx, ohmsText( r ), x + 22, top + k * 0.72, { color: P.c1, size, align: 'left', halo: 2 } );
					label( ctx, `${ ( amps * 1000 ).toFixed( 1 ) } mA`, x + 24, top + k * 2.05, { color: over ? P.c5 : P.text, size, align: 'left', halo: 2 } );
					path.set( [ x, top, x, low ] );
					charge( ctx, path.subarray( 0, 4 ), moved * Math.min( 3, 0.2 + amps * 60 ), P.c5, { gap: 16, alpha: Math.min( 1, amps * 200 ) } );
					graph.frame( ctx, b );
					graph.curve( ctx, ( u ) => diode( u ) * 1000, '#E5484D' );
					graph.curve( ctx, ( u ) => ( SUPPLY - u ) / ( r + PIN ) * 1000, P.c1, { width: 2 } );
					const limit = graph.py( 40 );
					line( ctx, graph.box.x, limit, graph.box.x + graph.box.w, limit, withAlpha( P.c5, 0.55 ), 1.2, [ 6, 5 ] );
					label( ctx, 'most a pin can give', graph.box.x + graph.box.w - 4, limit - size * 0.7, { color: P.c5, size: size * 0.82, align: 'right', halo: 2 } );
					graph.point( ctx, v, amps * 1000, over ? P.c5 : P.c2 );

				}
			} );
			fig.slider( slider, 'ohms', { label: 'The resistor', map: ( t ) => Math.round( 22 * Math.pow( 10000 / 22, t ) ), unmap: ( r ) => Math.log( r / 22 ) / Math.log( 10000 / 22 ), format: ( t ) => `${ ohmsText( 22 * Math.pow( 10000 / 22, t ) ) }, the board's own light has 1 kΩ`, color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'uno-dimming',
		title: 'Dimming by blinking',
		text: 'A pin is either on or off, so to dim a light the chip switches it on and off 976 times a second, far faster than an eye can follow, and it decides when by letting a <span class="naz-c3">counter</span> run from 0 to 255 over and over and keeping the pin on while the count is below <span class="naz-c1">a number</span> the program sets, so that the share of the time the pin is on, and with it the brightness the eye sees, follows that number.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), CYCLES = 3;
			let phase = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.9 ),
				animated: true,
				label: 'A counter running from 0 to 255, the number it is compared with, the pin that is on while the count is below it, and the light it dims',
				params: { level: 64 },
				update( f, dt ) {

					phase = ( phase + dt * 0.45 ) % CYCLES;

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), left = 70, right = f.width - ( small ? 56 : 110 ), w = right - left, top = size * 2.4, h1 = ( f.height - top - size * 4 ) * 0.58, h2 = ( f.height - top - size * 4 ) * 0.28, y1 = top + h1, y2 = y1 + size * 2.6 + h2, n = f.params.level, share = n / 256;
					const px = ( t ) => left + w * t / CYCLES;
					ctx.beginPath();
					for ( let c = 0; c < CYCLES; c ++ ) {

						ctx.moveTo( px( c ), y1 );
						ctx.lineTo( px( c + 1 ), y1 - h1 );
						ctx.lineTo( px( c + 1 ), y1 );

					}

					ctx.lineWidth = 2;
					ctx.strokeStyle = withAlpha( P.c3, 0.85 );
					ctx.stroke();
					const yn = y1 - h1 * share;
					line( ctx, left, yn, right, yn, P.c1, 2, [ 6, 5 ] );
					label( ctx, String( n ), right + 8, yn, { color: P.c1, size, align: 'left', halo: 0 } );
					label( ctx, 'counter', left - 8, y1 - h1 * 0.5, { color: P.c3, size: size * 0.86, align: 'right', halo: 0 } );
					label( ctx, 'pin', left - 8, y2 - h2 * 0.5, { color: P.c5, size: size * 0.86, align: 'right', halo: 0 } );
					ctx.beginPath();
					for ( let c = 0; c < CYCLES; c ++ ) {

						ctx.moveTo( px( c ), y2 );
						ctx.lineTo( px( c ), y2 - h2 );
						ctx.lineTo( px( c + share ), y2 - h2 );
						ctx.lineTo( px( c + share ), y2 );
						ctx.lineTo( px( c + 1 ), y2 );

					}

					ctx.lineJoin = 'miter';
					ctx.lineWidth = 2.6;
					ctx.strokeStyle = P.c5;
					ctx.stroke();
					// where the counter is now
					const c = Math.floor( phase ), t = phase - c, x = px( phase ), on = t < share;
					line( ctx, x, top - size * 0.6, x, y2 + 4, withAlpha( P.ink, 0.35 ), 1 );
					ctx.fillStyle = P.c3;
					ctx.beginPath();
					ctx.arc( x, y1 - h1 * t, 5, 0, Math.PI * 2 );
					ctx.fill();
					label( ctx, `count ${ Math.floor( t * 256 ) }, pin ${ on ? 'on' : 'off' }`, f.width / 2, size * 0.9, { color: P.text, size, halo: 0 } );
					label( ctx, '1.02 ms', ( px( 0 ) + px( 1 ) ) / 2, y2 + size * 1.1, { color: P.muted, size: size * 0.82, halo: 0, weight: 400 } );
					// the light, as the eye sees it and as it really is
					const lx = right + ( small ? 30 : 62 ), ly = y2 - h2 * 0.5;
					lamp( ctx, lx, ly, small ? 13 : 17, on ? 1 : 0.02, '#E5484D' );
					lamp( ctx, lx, y1 - h1 * 0.25, small ? 13 : 17, Math.sqrt( share ), '#E5484D' );
					if ( ! small ) label( ctx, 'to the eye', lx, y1 - h1 * 0.25 + size * 1.7, { color: P.muted, size: size * 0.8, halo: 0, weight: 400 } );

				}
			} );
			fig.slider( slider, 'level', { label: 'The number the counter is compared with', map: ( t ) => Math.round( t * 255 ), unmap: ( v ) => v / 255, format: ( t ) => `${ Math.round( t * 255 ) }, the pin is on ${ Math.round( t * 255 / 256 * 100 ) } percent of the time`, color: P.c1 } );
			return fig;

		}
	}
];
