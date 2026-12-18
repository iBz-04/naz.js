// Holding a thought: neurons in the prefrontal cortex that keep firing for a place after it is gone, and a network that brings
// back a whole memory from a piece of it.
import { Figure, label, labelSize, line, mix, palette, smoothstep, withAlpha, write } from 'naz.js/explain';
import { narrow, wide } from '../../computers/panes.js';
import { Recall, Ring } from './model.js';
import { seeded } from './plots.js';

const TAU = Math.PI * 2;

/** A firing rate as a colour, from the paper at rest through yellow to red at the most a neuron here fires. */
const heat = ( P, r ) => r < 30 ? mix( P.paper, P.c0, smoothstep( 4, 30, r ) ) : mix( P.c0, P.c5, smoothstep( 30, 60, r ) );

/** The phases of one trial of the task, in milliseconds from its start. */
const TRIAL = { look: 600, cue: 1100, delay: 4100, end: 5400 };

/** Pictures twelve squares by twelve that the memory network stores. */
const PICTURES = {
	house: [ '.....##.....', '....####....', '...######...', '..########..', '.##########.', '############', '.##......##.', '.##.##...##.', '.##.##.####.', '.##....####.', '.##....####.', '.##########.' ],
	tree: [ '....####....', '..########..', '.##########.', '############', '############', '.##########.', '..########..', '....####....', '.....##.....', '.....##.....', '....####....', '..########..' ],
	fish: [ '............', '....####....', '..#######..#', '.#########.#', '##.########.', '############', '############', '.#########.#', '..#######..#', '....####....', '............', '............' ],
	key: [ '.####.......', '##..##......', '#....#......', '#....#######', '#....#######', '##..##...#.#', '.####....#.#', '............', '....#....#..', '...###..###.', '..#####.###.', '....#.......' ]
};
const NAMES = Object.keys( PICTURES );
const PATTERNS = NAMES.map( ( k ) => Int8Array.from( PICTURES[ k ].join( '' ), ( c ) => c === '#' ? 1 : - 1 ) );

export const figures = [
	{
		id: 'hold',
		title: 'Keeping a place in mind',
		text: 'When a monkey is taught to look at the middle of a screen, see a light flash at one of eight places and, only after a few seconds of nothing, look to where the light was, some neurons in its <span class="naz-c0">prefrontal cortex</span> keep firing through those empty seconds, each for the place it prefers, as Funahashi, Bruce and Goldman-Rakic recorded in 1989, and that firing is the thought being held, which this figure runs as a ring of 96 neurons in which those that prefer nearby places excite each other and the rest hold each other back, so that once the flash has started a hill of firing it keeps itself going with nothing from the eye, drifting a little as the neurons\' noise jostles it, which is why a place held longer is remembered less exactly, and the slider weakens the connections until the hill dies away and the place is forgotten.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), ring = new Ring( 96 ), random = seeded( 21 ), columns = 270, history = [];
			let clock = 0, target = 2, gaze = null;
			const fig = new Figure( container, {
				aspect: wide( 1.5, 0.95 ),
				animated: true,
				label: 'A screen where a light flashes at one of eight places, beside a ring of neurons whose firing holds the place after the light has gone, above a record of their firing over the trial',
				params: { strength: 1 },
				update( f, dt ) {

					ring.strength = f.params.strength;
					const ms = Math.min( dt, 0.05 ) * 1000;
					for ( let s = 0; s < ms; s += 1 ) {

						clock += 1;
						if ( clock >= TRIAL.end ) {

							clock = 0;
							target = ( target + 3 + Math.floor( random() * 3 ) ) % 8;
							ring.clear();
							history.length = 0;
							gaze = null;

						}

						ring.cue( target / 8 * TAU, clock >= TRIAL.look && clock < TRIAL.cue ? 14 : 0 );
						ring.step( 1 );
						if ( clock % 20 === 0 ) history.push( Float32Array.from( ring.r ) );

					}

					if ( clock >= TRIAL.delay && ! gaze ) {

						const read = ring.read();
						gaze = { at: read.at, held: read.top > 30 };

					}

				},
				draw( f, ctx ) {

					const thin = narrow(), size = labelSize( 15 ), top = Math.round( f.height * ( thin ? 0.66 : 0.64 ) );
					const half = f.width / 2, r = Math.min( half * 0.36, top * 0.36 );
					// the screen the animal looks at
					const sx = half * 0.5, sy = top * 0.5, sw = Math.min( half * 0.86, top * 0.9 ), sh = sw * 0.82;
					ctx.fillStyle = '#2E3038';
					ctx.beginPath();
					ctx.roundRect( sx - sw / 2, sy - sh / 2, sw, sh, 8 );
					ctx.fill();
					const spot = sh * 0.36;
					for ( let i = 0; i < 8; i ++ ) {

						const a = i / 8 * TAU, x = sx + Math.cos( a ) * spot, y = sy - Math.sin( a ) * spot, lit = i === target && clock >= TRIAL.look && clock < TRIAL.cue;
						ctx.beginPath();
						ctx.arc( x, y, lit ? sh * 0.05 : sh * 0.022, 0, TAU );
						ctx.fillStyle = lit ? '#FFF2B8' : withAlpha( '#FFFFFF', 0.16 );
						ctx.fill();

					}

					line( ctx, sx - 6, sy, sx + 6, sy, '#FFFFFF', 2 );
					line( ctx, sx, sy - 6, sx, sy + 6, '#FFFFFF', 2 );
					const phase = clock < TRIAL.look ? 'look at the middle' : clock < TRIAL.cue ? 'a light flashes' : clock < TRIAL.delay ? `remember it  ${ ( ( clock - TRIAL.cue ) / 1000 ).toFixed( 1 ) } s` : gaze && gaze.held ? 'now look where it was' : 'forgotten';
					if ( gaze && gaze.held ) {

						const u = smoothstep( TRIAL.delay, TRIAL.delay + 250, clock ), x = sx + Math.cos( gaze.at ) * spot * u, y = sy - Math.sin( gaze.at ) * spot * u;
						ctx.strokeStyle = P.c2;
						ctx.lineWidth = 2.5;
						ctx.beginPath();
						ctx.arc( x, y, sh * 0.065, 0, TAU );
						ctx.stroke();

					}

					write( ctx, phase, sx, sy + sh / 2 + size * 1.1, P.text, size );
					// the ring of neurons, each drawn where its preferred place is on the screen
					const cx = half * 1.5, cy = top * 0.5;
					for ( let i = 0; i < ring.n; i ++ ) {

						const a = ring.angle( i ), x = cx + Math.cos( a ) * r, y = cy - Math.sin( a ) * r;
						ctx.beginPath();
						ctx.arc( x, y, Math.max( 2.4, r * TAU / ring.n * 0.42 ), 0, TAU );
						ctx.fillStyle = heat( P, ring.r[ i ] );
						ctx.fill();
						ctx.strokeStyle = withAlpha( P.ink, 0.35 );
						ctx.lineWidth = 0.8;
						ctx.stroke();

					}

					const held = ring.read();
					write( ctx, '96 prefrontal neurons', cx, cy - size * 0.5, P.text, size );
					write( ctx, `busiest at ${ Math.round( held.top ) } spikes a second`, cx, cy + size * 0.8, P.muted, labelSize( 13 ), 'center', thin ? 0 : 1 );
					// the record of the whole trial, neurons upwards and time across, as it is drawn from recordings
					const bx = size * 4.6, bw = f.width - bx - 12, by = top + size * 0.6, bh = f.height - top - size * 2.4, cw = bw / columns, ch = bh / ring.n;
					for ( let c = 0; c < history.length; c ++ ) for ( let i = 0; i < ring.n; i += 1 ) {

						const v = history[ c ][ i ];
						if ( v < 4 ) continue;
						ctx.fillStyle = heat( P, v );
						ctx.fillRect( bx + c * cw, by + bh - ( i + 1 ) * ch, cw + 0.5, ch + 0.5 );

					}

					ctx.strokeStyle = withAlpha( P.ink, 0.4 );
					ctx.lineWidth = 1;
					ctx.strokeRect( bx, by, bw, bh );
					for ( const [ t, name ] of [[ TRIAL.look, 'flash' ], [ TRIAL.cue, 'remembering' ], [ TRIAL.delay, 'answer' ]] ) {

						const x = bx + t / 20 * cw;
						line( ctx, x, by, x, by + bh, withAlpha( P.ink, 0.3 ), 1, [ 3, 3 ] );
						label( ctx, name, x + 4, by + bh + size * 0.8, { color: P.muted, size: labelSize( 13 ), align: 'left', halo: 0 } );

					}

					label( ctx, 'neurons', bx - 6, by + bh / 2, { color: P.muted, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'strength', { label: 'Strength of the connections', color: P.c0, map: ( t ) => 0.6 + t * 0.6, unmap: ( v ) => ( v - 0.6 ) / 0.6, format: ( t ) => `${ Math.round( ( 0.6 + t * 0.6 ) * 100 ) }% of the tuned strength` } );
			return fig;

		}
	},
	{
		id: 'recall',
		title: 'Bringing back a memory',
		text: 'A memory is not kept in one place but in the strengths of the connections among many neurons, and in a network where every neuron is connected to every other, like the region of the hippocampus called CA3, storing a pattern of firing means strengthening the connections between the neurons that fire together, so that when part of the pattern comes back, the neurons that are firing call up the ones that fired with them, one after another, until the whole pattern is back, which this figure runs as the network Hopfield described in 1982 with 144 neurons that have stored four pictures, starting from a picture with much of it lost and letting each neuron in turn follow the others, and when too much is lost it can settle on a blend of two pictures, a memory of something that never happened.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), net = new Recall( PATTERNS );
			let settled = 0, changes = 0;
			const restart = ( f ) => {

				net.start( f.params.memory, f.params.lost );
				settled = 0;
				changes = 0;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.9 ),
				animated: true,
				label: 'A grid of 144 neurons that starts from a damaged picture and settles into the whole of a stored picture, beside the four pictures it has stored',
				params: { memory: 0, lost: 0.55 },
				setup( f ) {

					restart( f );

				},
				onParam( f ) {

					restart( f );

				},
				update( f, dt ) {

					if ( settled > 0 ) {

						settled += dt;
						if ( settled > 2.2 ) restart( f );
						return;

					}

					let quiet = true;
					for ( let i = 0; i < 2; i ++ ) if ( net.update() ) {

						quiet = false;
						changes ++;

					}

					// once a full pass over the neurons changes nothing the network is at rest
					if ( quiet ) {

						f.state.still = ( f.state.still || 0 ) + 2;
						if ( f.state.still >= net.n ) settled = 0.001;

					} else f.state.still = 0;

				},
				draw( f, ctx ) {

					const thin = narrow(), size = labelSize( 15 ), gridSide = thin ? Math.min( f.width * 0.8, f.height * 0.55 ) : Math.min( f.width * 0.48, f.height * 0.84 );
					const gx = thin ? ( f.width - gridSide ) / 2 : f.width * 0.05, gy = thin ? size * 0.5 : ( f.height - gridSide ) / 2, cell = gridSide / 12;
					for ( let i = 0; i < net.n; i ++ ) {

						const x = gx + ( i % 12 ) * cell, y = gy + Math.floor( i / 12 ) * cell;
						ctx.fillStyle = net.x[ i ] > 0 ? '#3B3E4A' : '#F1ECE4';
						ctx.fillRect( x + 1, y + 1, cell - 2, cell - 2 );

					}

					ctx.strokeStyle = withAlpha( P.ink, 0.5 );
					ctx.strokeRect( gx, gy, gridSide, gridSide );
					// the stored pictures, each with how closely the network now matches it
					const overlaps = net.overlaps(), tw = thin ? f.width / 4 - 12 : ( f.width - gx - gridSide - 40 ) / 2 - 16;
					const th = thin ? Math.min( tw, f.height - gy - gridSide - size * 3.5 ) : Math.min( tw, ( f.height - size * 5 ) / 2 );
					for ( let k = 0; k < PATTERNS.length; k ++ ) {

						const col = thin ? k : k % 2, row = thin ? 0 : Math.floor( k / 2 );
						const x = thin ? 6 + col * ( f.width / 4 ) : gx + gridSide + 40 + col * ( tw + 24 ), y = thin ? gy + gridSide + size * 1.6 : size * 1.2 + row * ( th + size * 2.6 ), c = th / 12;
						const m = overlaps[ k ];
						for ( let i = 0; i < net.n; i ++ ) {

							ctx.fillStyle = PATTERNS[ k ][ i ] > 0 ? mix( '#B9B3AA', P.c2, smoothstep( 0.5, 1, m ) ) : '#F4F0EA';
							ctx.fillRect( x + ( i % 12 ) * c, y + Math.floor( i / 12 ) * c, c + 0.3, c + 0.3 );

						}

						const share = Math.max( 0, m );
						ctx.fillStyle = withAlpha( P.ink, 0.1 );
						ctx.fillRect( x, y + th + 6, th, 5 );
						ctx.fillStyle = P.c2;
						ctx.fillRect( x, y + th + 6, th * share, 5 );
						label( ctx, `${ NAMES[ k ] }  ${ Math.round( share * 100 ) }%`, x, y + th + 12 + size * 0.6, { color: m > 0.97 ? P.c2 : P.muted, size: labelSize( 13 ), align: 'left', halo: 0 } );

					}

					const text = settled > 0 ? ( overlaps.some( ( m ) => m > 0.97 ) ? 'remembered' : 'settled on a blend' ) : `recalling, ${ changes } neurons changed`;
					label( ctx, text, gx, gy + gridSide + size * 0.9, { color: settled > 0 ? P.c2 : P.text, size, align: 'left', halo: 0, alpha: thin ? 0 : 1 } );

				}
			} );
			fig.segmented( seg, 'memory', NAMES.map( ( n ) => n[ 0 ].toUpperCase() + n.slice( 1 ) ), { label: 'Picture to start from' } );
			fig.slider( slider, 'lost', { label: 'How much is lost', color: P.c2, format: ( t ) => `${ Math.round( t * 100 ) }% of the neurons set at random` } );
			return fig;

		}
	}
];
