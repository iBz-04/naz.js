// Running a program: instructions that follow each other through the same circuits, and the long way to the memory.
import { Figure, label, labelSize, line, palette, seededRandom, shade, smoothstep, withAlpha } from 'naz.js/explain';
import { narrow, wide } from '../panes.js';

// --- instructions in a line -------------------------------------------------------------

const STAGES = [ 'fetch', 'decode', 'read', 'work out', 'write' ], STEPS = [ 'load a', 'load b', 'add', 'store', 'jump back' ], JUMP = 4, DECIDED = 3; // the stage in which it is known where a jump leads

/** Instructions moving through the stages of a processor, one step for each beat of its clock. */
class Pipeline {

	constructor() {

		this.random = seededRandom( 5 );
		this.slots = []; // { id, kind, lane, stage, gone }
		this.next = 0;
		this.beats = 0;
		this.finished = new Float32Array( 40 );
		this.mode = 1;
		this.miss = 0;

	}

	beat() {

		const lanes = this.mode === 2 ? 4 : 1;
		let done = 0, flushed = false;
		for ( const s of this.slots ) {

			if ( s.gone ) continue;
			s.stage ++;
			if ( s.stage === STAGES.length ) {

				s.gone = 'done';
				done ++;

			}

			// a jump that went another way than was guessed makes everything behind it worthless
			if ( s.kind === JUMP && s.stage === DECIDED && s.wrong ) {

				flushed = true;
				for ( const o of this.slots ) if ( o.id > s.id && ! o.gone ) o.gone = 'thrown';

			}

		}

		this.slots = this.slots.filter( ( s ) => ! s.gone || s.age ++ < 1 );
		const free = this.mode === 0 ? ! this.slots.some( ( s ) => ! s.gone ) : ! flushed;
		if ( free ) for ( let lane = 0; lane < lanes; lane ++ ) {

			const kind = this.next % STEPS.length;
			this.slots.push( { id: this.next ++, kind, lane, stage: 0, gone: null, age: 0, wrong: kind === JUMP && this.random() < this.miss } );

		}

		this.finished[ this.beats % 40 ] = done;
		this.beats ++;

	}

	/** Instructions finished for each beat, over the last forty. */
	rate() {

		const n = Math.min( 40, this.beats );
		let sum = 0;
		for ( let i = 0; i < n; i ++ ) sum += this.finished[ i ];
		return n > 0 ? sum / n : 0;

	}

}

// --- the memory and its caches -------------------------------------------------------------

const SIDE = 1024, NUMBER = 8, LINE = 64; // a square of numbers of eight bytes each, fetched in lines of 64
const LEVELS = [ { name: 'first cache', sets: 64, ways: 8, cost: 4 }, { name: 'second cache', sets: 512, ways: 8, cost: 12 }, { name: 'third cache', sets: 8192, ways: 16, cost: 36 } ], MEMORY = 236; // beats each takes to answer

/** Caches that throw out what was used longest ago, as the real ones nearly do. */
class Caches {

	constructor() {

		this.tags = LEVELS.map( ( l ) => new Int32Array( l.sets * l.ways ).fill( - 1 ) );
		this.used = LEVELS.map( ( l ) => new Int32Array( l.sets * l.ways ) );
		this.counts = new Float64Array( 4 );
		this.time = 0;
		this.beats = 0;
		this.reads = 0;

	}

	/** Reads a byte address and returns the level that had it, 3 for the memory itself. */
	read( address ) {

		const block = Math.floor( address / LINE );
		let found = 3;
		this.time ++;
		for ( let k = 0; k < 3; k ++ ) {

			const { sets, ways } = LEVELS[ k ], from = ( block % sets ) * ways, tags = this.tags[ k ], used = this.used[ k ];
			let oldest = from, hit = - 1;
			for ( let i = from; i < from + ways; i ++ ) {

				if ( tags[ i ] === block ) hit = i;
				if ( used[ i ] < used[ oldest ] ) oldest = i;

			}

			if ( hit < 0 ) tags[ hit = oldest ] = block;
			else if ( found === 3 ) found = k;
			used[ hit ] = this.time;
			if ( found === k ) break;

		}

		this.counts[ found ] ++;
		this.reads ++;
		this.beats += found === 3 ? MEMORY : LEVELS[ found ].cost;
		return found;

	}

}

export const figures = [
	{
		id: 'pipeline',
		title: 'One behind the other',
		text: 'Getting one instruction done takes several beats, since it has to be fetched from memory, decoded, given its numbers, worked out and its answer written down, but the circuits for each of these steps would stand idle most of the time, so a processor starts the next instruction one beat behind the last, and a wide one starts several at once, which goes wrong only when a <span class="naz-c5">jump</span> leads somewhere other than was guessed and everything that had been started behind it has to be thrown away.',
		controls: [ 'segmented', 'slider' ],
		build( container, modeEl, missEl ) {

			const P = palette(), line_ = new Pipeline(), BEAT = 0.62, COLORS = [ P.c3, P.c2, P.c0, P.c4, P.c5 ];
			let phase = 0;
			for ( let i = 0; i < 40; i ++ ) line_.beat();
			const fig = new Figure( container, {
				aspect: wide( 1.75, 1 ),
				animated: true,
				label: 'Instructions moving through the five stages of a processor, with a count of how many are finished on each beat',
				params: { mode: 1, miss: 0 },
				onParam( f, key, value ) {

					if ( key === 'miss' ) line_.miss = value;
					if ( key === 'mode' ) {

						line_.mode = value;
						line_.slots.length = 0;
						line_.beats = 0;

					}

				},
				update( f, dt ) {

					phase += dt / BEAT;
					while ( phase >= 1 ) {

						phase -= 1;
						line_.beat();

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( 16 ), lanes = line_.mode === 2 ? 4 : 1, col = W / 5, top = size * 3.4, low = H - size * 4.2, row = ( low - top ) / 4, h = Math.min( row * 0.72, 44 ), t = smoothstep( 0, 0.55, phase );
					for ( let i = 0; i < 5; i ++ ) {

						ctx.fillStyle = withAlpha( P.ink, i % 2 ? 0.025 : 0.055 );
						ctx.beginPath();
						ctx.roundRect( col * i + 3, size * 2.4, col - 6, low - size * 2.4, 8 );
						ctx.fill();
						label( ctx, STAGES[ i ], col * ( i + 0.5 ), size * 1.2, { color: P.text, size: size * ( narrow() ? 0.82 : 1 ), halo: 0 } );

					}

					for ( const s of line_.slots ) {

						const x = col * ( s.stage - 1 + t + 0.5 ), y = top + row * ( lanes === 1 ? 1.5 : s.lane ) + row / 2, w = col * 0.84, thrown = s.gone === 'thrown', color = COLORS[ s.kind ];
						const alpha = thrown ? 1 - t : s.gone ? 1 - t : s.stage === 0 ? t : 1;
						if ( alpha <= 0 ) continue;
						ctx.globalAlpha = alpha;
						ctx.beginPath();
						ctx.roundRect( ( thrown ? col * ( s.stage + 0.5 ) : x ) - w / 2, y - h / 2 + ( thrown ? t * 14 : 0 ), w, h, 8 );
						ctx.fillStyle = P.paper;
						ctx.fill();
						ctx.fillStyle = withAlpha( color, thrown ? 0.12 : 0.3 );
						ctx.fill();
						ctx.lineWidth = 1.6;
						ctx.strokeStyle = thrown ? P.c5 : shade( color, 0.7 );
						ctx.stroke();
						label( ctx, STEPS[ s.kind ], thrown ? col * ( s.stage + 0.5 ) : x, y + ( thrown ? t * 14 : 0 ), { color: shade( color, 0.55 ), size: size * ( narrow() ? 0.72 : 0.92 ), halo: 0 } );
						ctx.globalAlpha = 1;

					}

					const rate = line_.rate(), full = [ 0.2, 1, 4 ][ line_.mode ], x0 = 72, x1 = W - 12, y = H - size * 1.5;
					ctx.fillStyle = withAlpha( P.c2, 0.16 );
					ctx.beginPath();
					ctx.roundRect( x0, y - 5, x1 - x0, 10, 5 );
					ctx.fill();
					ctx.fillStyle = P.c2;
					ctx.beginPath();
					ctx.roundRect( x0, y - 5, Math.max( 10, ( x1 - x0 ) * rate / 4 ), 10, 5 );
					ctx.fill();
					label( ctx, `${ rate.toFixed( rate < 1 ? 2 : 1 ) } finished on each beat${ rate < full * 0.97 && line_.beats > 12 ? `, of ${ full } at best` : '' }`, x0, y - size * 1.2, { color: shade( P.c2, 0.8 ), size, align: 'left', halo: 0 } );

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'One at a time', 'In a line', 'Four lines' ], { label: 'How the instructions are started' } );
			fig.slider( missEl, 'miss', { label: 'Share of jumps that are guessed wrong', color: P.c5, format: ( t ) => `${ Math.round( t * 100 ) } percent` } );
			return fig;

		}
	},
	{
		id: 'distance',
		title: 'The long way to the memory',
		text: 'The memory of a computer is far slower than its processor, so copies of what was used last are kept in <span class="naz-c2">three caches</span> on the chip, each larger and slower than the one before, and when a core asks all four for something at the same moment the first has answered after 4 beats, the second after 12 and the third after 36, while the <span class="naz-c5">memory</span> needs about 236, time in which the core could have worked through hundreds of instructions.',
		controls: [],
		build( container ) {

			const P = palette(), ROWS = [[ 'first cache', '32 KB', 4 ], [ 'second cache', '256 KB', 12 ], [ 'third cache', '8 MB', 36 ], [ 'memory', 'gigabytes', 236 ]], COLORS = [ P.c2, shade( P.c2, 0.85 ), shade( P.c2, 0.7 ), P.c5 ], REST = 60;
			return new Figure( container, {
				aspect: wide( 1.95, 1.05 ),
				animated: true,
				label: 'Four requests leaving a processor core at once and coming back from three caches and the memory after 4, 12, 36 and 236 beats',
				draw( f, ctx ) {

					// most of the round is spent waiting for the memory, so time runs faster once the caches have answered
					const size = labelSize( 16 ), small = narrow(), W = f.width, H = f.height, round = f.time % 11, beats = round < 4 ? round * 10 : 40 + ( round - 4 ) * ( 196 + REST ) / 7, left = small ? 86 : 150, right = W - ( small ? 64 : 96 ), row = ( H - size * 3.4 ) / 4;
					label( ctx, `${ Math.min( 236, Math.floor( beats ) ) } beats`, W / 2, size * 1.1, { color: P.text, size: size * 1.15, halo: 0 } );
					for ( let i = 0; i < 4; i ++ ) {

						const [ name, capacity, cost ] = ROWS[ i ], y = size * 2.6 + row * ( i + 0.5 ), span = ( right - left ) * ( 0.16 + 0.84 * i / 3 ), t = Math.min( 1, beats / cost ), out = t < 0.5 ? t * 2 : 2 - t * 2, x = left + span * out, back = t >= 1;
						label( ctx, name, left - 14, y - size * 0.5, { color: COLORS[ i ], size: size * ( small ? 0.82 : 1 ), align: 'right', halo: 0 } );
						label( ctx, capacity, left - 14, y + size * 0.62, { color: P.muted, size: size * 0.8, align: 'right', halo: 0, weight: 400 } );
						line( ctx, left, y, left + span, y, withAlpha( P.ink, 0.16 ), 2 );
						ctx.fillStyle = withAlpha( COLORS[ i ], 0.2 );
						ctx.beginPath();
						ctx.roundRect( left + span - 4, y - row * 0.3, 9 + i * 7, row * 0.6, 4 );
						ctx.fill();
						ctx.lineWidth = 1.5;
						ctx.strokeStyle = COLORS[ i ];
						ctx.stroke();
						ctx.beginPath();
						ctx.arc( back ? left : x, y, back ? 7 : 6, 0, Math.PI * 2 );
						ctx.fillStyle = COLORS[ i ];
						ctx.fill();
						label( ctx, back ? `${ cost } beats` : '', W - 6, y, { color: COLORS[ i ], size: size * 0.95, align: 'right', halo: 0 } );

					}

					ctx.fillStyle = P.paper;
					ctx.beginPath();
					ctx.roundRect( left - 5, size * 2.6 + row * 0.14, 10, row * 3.72, 5 );
					ctx.fillStyle = withAlpha( P.c3, 0.5 );
					ctx.fill();

				}
			} );

		}
	},
	{
		id: 'caches',
		title: 'The same sum, two ways',
		text: 'Here a program adds up a million numbers laid out as a square in memory, and since a cache never fetches one number alone but a row of eight, going along the rows finds seven out of every eight already there, while going down the columns asks for a new row every time and has used up the cache before it comes back for the neighbours, so the same sum, with the same number of additions, takes nearly twice as long here, and longer still on a real machine, which also starts fetching ahead as soon as it sees a program reading along a row.',
		controls: [ 'segmented' ],
		build( container, wayEl ) {

			const P = palette(), COLORS = [ '#BFE3D6', '#7CC4AC', '#3E9478', P.c5 ], NAMES = [ 'first cache', 'second cache', 'third cache', 'memory' ], SHOWN = 32, map = new Int8Array( SHOWN * SHOWN );
			const runs = [ 0, 1 ].map( () => ( { caches: new Caches(), n: 0 } ) );
			const go = ( way, count ) => {

				const r = runs[ way ];
				for ( let i = 0; i < count; i ++ ) {

					const k = r.n ++ % ( SIDE * SIDE ), major = Math.floor( k / SIDE ), minor = k % SIDE, x = way === 0 ? minor : major, y = way === 0 ? major : minor, found = r.caches.read( ( y * SIDE + x ) * NUMBER );
					if ( way === shown && x < SHOWN && y < SHOWN ) map[ y * SHOWN + x ] = found + 1;

				}

			};

			let shown = 0, slow = 0;
			// the averages are taken over the whole square at once; what is seen is its first corner, slowly
			const mean = [ 0, 1 ].map( ( way ) => {

				go( way, SIDE * SIDE );
				const c = runs[ way ].caches;
				return { beats: c.beats / c.reads, share: Array.from( c.counts, ( n ) => n / c.reads ) };

			} );
			const restart = ( way ) => {

				shown = way;
				map.fill( 0 );
				runs[ way ] = { caches: new Caches(), n: 0 };
				slow = 0;

			};

			restart( 0 );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.78 ),
				animated: true,
				label: 'A corner of a square of numbers being read along its rows or down its columns, each coloured by where it was found, with the average time for a read',
				params: { way: 0 },
				onParam( f, key, value ) {

					if ( key === 'way' ) restart( value );

				},
				update( f, dt ) {

					// the part of the square that is off the figure goes by in no time
					slow += dt * 62;
					const r = runs[ shown ];
					while ( slow >= 1 ) {

						slow -= 1;
						go( shown, 1 );
						if ( r.n % SIDE === SHOWN ) go( shown, SIDE - SHOWN );
						if ( r.n >= SIDE * SHOWN ) {

							restart( shown );
							return;

						}

					}

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), side = small ? Math.min( f.width * 0.82, f.height * 0.55 ) : f.height * 0.94, x0 = small ? ( f.width - side ) / 2 : 4, y0 = small ? 4 : ( f.height - side ) / 2, cell = side / SHOWN;
					for ( let y = 0; y < SHOWN; y ++ ) for ( let x = 0; x < SHOWN; x ++ ) {

						const v = map[ y * SHOWN + x ];
						ctx.fillStyle = v === 0 ? withAlpha( P.ink, 0.07 ) : COLORS[ v - 1 ];
						ctx.fillRect( x0 + x * cell + 0.6, y0 + y * cell + 0.6, cell - 1.2, cell - 1.2 );

					}

					for ( let x = 0; x <= SHOWN; x += 8 ) line( ctx, x0 + x * cell, y0, x0 + x * cell, y0 + side, withAlpha( P.ink, 0.25 ), 1 );
					const left = small ? 70 : x0 + side + size * 1.6, top = small ? y0 + side + size * 1.5 : f.height * 0.14, w = f.width - left - 10, m = mean[ shown ], step = small ? size * 1.45 : size * 1.75;
					for ( let i = 0; i < 4; i ++ ) {

						const y = top + step * i, share = m.share[ i ];
						ctx.fillStyle = COLORS[ i ];
						ctx.fillRect( left, y - size * 0.42, size * 0.84, size * 0.84 );
						label( ctx, NAMES[ i ], left + size * 1.3, y, { color: P.text, size: size * 0.92, align: 'left', halo: 0 } );
						label( ctx, `${ share > 0 && share < 0.1 ? ( share * 100 ).toFixed( 1 ) : Math.round( share * 100 ) }%`, left + w, y, { color: P.text, size: size * 0.92, align: 'right', halo: 0 } );

					}

					// the two averages to one scale
					const y1 = top + step * 4 + size * ( small ? 0.4 : 1.4 ), most = Math.max( mean[ 0 ].beats, mean[ 1 ].beats );
					for ( let k = 0; k < 2; k ++ ) {

						const y = y1 + k * size * ( small ? 2.1 : 3 ), on = k === shown;
						label( ctx, `${ [ 'along the rows', 'down the columns' ][ k ] }: ${ mean[ k ].beats.toFixed( mean[ k ].beats < 20 ? 1 : 0 ) } beats a read`, left, y, { color: on ? P.text : P.muted, size: size * 0.92, align: 'left', halo: 0 } );
						ctx.fillStyle = on ? P.c3 : withAlpha( P.c3, 0.3 );
						ctx.beginPath();
						ctx.roundRect( left, y + size * 0.75, Math.max( 4, w * mean[ k ].beats / most ), small ? 6 : 9, 4 );
						ctx.fill();

					}

				}
			} );
			fig.segmented( wayEl, 'way', [ 'Along the rows', 'Down the columns' ], { label: 'The order in which the numbers are read' } );
			return fig;

		}
	}
];
