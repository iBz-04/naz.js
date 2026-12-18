// Being afraid: what runs through the brain in the first fraction of a second after something frightening comes into view, and how
// the amygdala learns what to fear and is later held back from it.
import { Vector3 } from 'naz.js';
import { Figure, label, labelSize, line, mix, palette, place, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { CORTEX, PARTS, anchor, brainModel, loadBrain, opacity } from './brain.js';
import { Conditioning, Fear, ROUTE } from './model.js';

const TAU = Math.PI * 2;

/** The first 600 milliseconds run slowed down this many times, and the 20 seconds after them speeded up. */
const SLOW = 14, FAST = 4000, SPLIT = 600, LONG = 20000;

/** Runs the fear circuit through one sighting and keeps what each region did. */
function sighting( threat, control ) {

	const fear = new Fear();
	fear.control = control;
	fear.show( threat );
	const early = [], late = [];
	for ( let t = 0; t < LONG; t ++ ) {

		fear.step( 1 );
		if ( t < SPLIT && t % 2 === 0 ) early.push( { ...fear.a } );
		if ( t % 100 === 0 ) late.push( fear.heart );

	}

	return { early, late };

}

/** A long curved shape on the ground as the eye sees it: coarse at first, and once the cortex has looked, a snake or a stick. */
function object( ctx, x, y, w, detail, threat ) {

	const P = palette(), path = ( k ) => {

		ctx.beginPath();
		for ( let i = 0; i <= 40; i ++ ) {

			const u = i / 40, px = x - w / 2 + u * w, py = y + Math.sin( u * TAU * 1.1 + 0.4 ) * w * 0.09 * k;
			i === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

		}

	};

	ctx.save();
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	// the coarse picture, all that the fast road carries
	ctx.globalAlpha = 1 - detail * 0.85;
	ctx.filter = 'blur(3px)';
	path( 1 );
	ctx.lineWidth = w * 0.09;
	ctx.strokeStyle = '#6F6A60';
	ctx.stroke();
	ctx.filter = 'none';
	ctx.globalAlpha = detail;
	path( 1 );
	if ( threat ) {

		ctx.lineWidth = w * 0.075;
		ctx.strokeStyle = '#7A7442';
		ctx.stroke();
		ctx.setLineDash( [ w * 0.035, w * 0.035 ] );
		ctx.lineWidth = w * 0.03;
		ctx.strokeStyle = '#3E3A22';
		ctx.stroke();
		ctx.setLineDash( [] );
		const hx = x + w / 2, hy = y + Math.sin( TAU * 1.1 + 0.4 ) * w * 0.09;
		ctx.fillStyle = '#6A6438';
		ctx.beginPath();
		ctx.ellipse( hx, hy, w * 0.06, w * 0.045, 0.3, 0, TAU );
		ctx.fill();
		ctx.strokeStyle = P.c5;
		ctx.lineWidth = 1.5;
		line( ctx, hx + w * 0.055, hy, hx + w * 0.1, hy + 3, P.c5, 1.5 );

	} else {

		ctx.lineWidth = w * 0.06;
		ctx.strokeStyle = '#8A6A45';
		ctx.stroke();
		ctx.lineWidth = 1.2;
		ctx.strokeStyle = '#5E4530';
		for ( const u of [ 0.2, 0.47, 0.75 ] ) {

			const px = x - w / 2 + u * w, py = y + Math.sin( u * TAU * 1.1 + 0.4 ) * w * 0.09;
			ctx.beginPath();
			ctx.ellipse( px, py, w * 0.018, w * 0.012, 0, 0, TAU );
			ctx.stroke();

		}

	}

	ctx.restore();

}

/**
 * The routes a signal takes, as lists of the parts it passes through, with the times it leaves and arrives in milliseconds after
 * the object comes into view, and the colour it is drawn in.
 */
const ROADS = [
	{ via: [ 'eye', 'colliculus', 'thalamus', 'amygdala' ], from: 0, to: ROUTE.fast, color: 'c5', name: 'fast road' },
	{ via: [ 'eye', 'geniculate', 'occipital' ], from: 0, to: ROUTE.cortex, color: 'c3', name: 'slow road' },
	{ via: [ 'occipital', 'fusiform' ], from: ROUTE.cortex, to: ROUTE.known, color: 'c3' },
	{ via: [ 'fusiform', 'amygdala' ], from: ROUTE.known, to: ROUTE.slow, color: 'c3', threat: true },
	{ via: [ 'fusiform', 'orbital' ], from: ROUTE.known, to: ROUTE.slow, color: 'c3' },
	{ via: [ 'orbital', 'amygdala' ], from: ROUTE.slow, to: ROUTE.judged, color: 'c2', safe: true },
	{ via: [ 'amygdala', 'hypothalamus' ], from: ROUTE.fast + 20, to: ROUTE.fast + 80, color: 'c5', alarm: true },
	{ via: [ 'amygdala', 'midbrain' ], from: ROUTE.fast + 20, to: ROUTE.fast + 90, color: 'c5', alarm: true }
];

export const figures = [
	{
		id: 'afraid',
		title: 'Something on the path',
		text: 'When a long curved shape appears on a path, the signal from the eye splits, and a coarse picture takes a <span class="naz-c5">fast road</span> through the thalamus straight to the <span class="naz-c5">amygdala</span>, which in people answers within about 75 milliseconds, before the visual cortex has worked out what the shape is, so the amygdala sets off the alarm on a guess, telling the hypothalamus to speed the heart and the brainstem to freeze the body, while the detailed picture takes the <span class="naz-c3">slow road</span> through the visual cortex, where by about 150 milliseconds the shape is known for what it is, and if it is only a stick, the <span class="naz-c2">prefrontal cortex</span> holds the amygdala back, so the heart that jumped settles again, and the slider weakens that hold, as is found in people with anxiety, until even a stick leaves the alarm ringing.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), s = stage( { euler: [ 0.18, - 1.2, 0.04 ] } ), middle = new Vector3( 0, 4, 0 ), two = areas();
			const model = brainModel( { ghost: 0.12, parts: [ ...CORTEX, 'cerebellum', 'thalamus', 'geniculate', 'colliculus', 'amygdala', 'hippocampus', 'hypothalamus', 'midbrain', 'pons', 'medulla' ], ready: () => fig.invalidate() } );
			s.root.add( model.root );
			const points = {}, spots = {};
			let keep = null, run = null, clock = 0, names = null;
			loadBrain().then( ( brain ) => {

				keep = keeper( model.root, middle );
				for ( const key of [ 'colliculus', 'thalamus', 'geniculate', 'amygdala', 'hypothalamus', 'midbrain', 'occipital', 'fusiform', 'orbital' ] ) points[ key ] = anchor( brain.geometries[ key ], false );
				points.occipital[ 0 ] *= 0.7;
				points.eye = [ 30, - 22, 84 ];
				for ( const key of Object.keys( points ) ) spots[ key ] = { x: 0, y: 0, z: 0, visible: false };
				names = columns( [[ 'thalamus', 'thalamus' ], [ 'amygdala', 'amygdala', P.c5 ], [ 'occipital', 'visual cortex', P.c3 ], [ 'fusiform', 'temporal cortex', P.c3 ], [ 'orbital', 'prefrontal cortex', P.c2 ], [ 'hypothalamus', 'hypothalamus' ], [ 'midbrain', 'brainstem' ]].map( ( [ key, text, color ] ) => [ text, model.root, ...points[ key ], color ] ) );
				for ( const key of CORTEX ) opacity( model.meshes[ key ], 0.1 );
				opacity( model.meshes.cerebellum, 0.12 );
				fig.invalidate();

			} );
			const early = new Graph( { x: [ 0, SPLIT / 2 ], y: [ 0, 1.1 ], across: 'milliseconds after it appears', up: 'activity', xs: [ 0, 50, 100, 150, 200, 250, 300 ], xText: ( v ) => String( v * 2 ), ys: [ 0.5, 1 ] } );
			const heart = new Graph( { x: [ 0, LONG / 100 ], y: [ 60, 130 ], across: 'seconds after it appears', up: 'heartbeats a minute', xs: [ 0, 50, 100, 150, 200 ], xText: ( v ) => String( v / 10 ), ys: [ 70, 100, 130 ] } );
			const tint = ( key, value ) => {

				const m = model.meshes[ key ];
				if ( m ) m.material.uniforms.color.value.set( mix( PARTS[ key ].color, '#FF2E1F', value ) );

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.56 ),
				animated: true,
				control: s.control,
				label: 'A see-through brain in which a signal from the eye runs to the amygdala by a fast road and through the visual cortex by a slow one, beside graphs of each region\'s activity and of the heart rate',
				params: { thing: 1, control: 1 },
				setup( f ) {

					run = sighting( f.params.thing === 0, f.params.control );

				},
				onParam( f ) {

					run = sighting( f.params.thing === 0, f.params.control );
					clock = 0;

				},
				update( f, dt ) {

					// slowed through the first fraction of a second, then hurried through the seconds the heart takes
					clock += clock < SPLIT ? dt * 1000 / SLOW : dt * FAST;
					if ( clock > LONG + 4000 ) clock = 0;

				},
				draw( f, ctx ) {

					if ( ! keep || ! run ) return;
					const [ a, b ] = panes( two, f, 0.6, 0.48 ), size = labelSize( 15 ), threat = f.params.thing === 0;
					const now = run.early[ Math.min( run.early.length - 1, Math.floor( Math.min( clock, SPLIT - 1 ) / 2 ) ) ];
					tint( 'amygdala', now.amygdala );
					tint( 'hypothalamus', now.hypothalamus * 0.8 );
					tint( 'midbrain', now.brainstem * 0.6 );
					const view = { width: a.w, height: a.h };
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					for ( const key of Object.keys( points ) ) place( view, model.root, s.camera, ...points[ key ], spots[ key ] );
					// the signals on their way, as beads running along each road
					const t = Math.min( clock, SPLIT );
					for ( const road of ROADS ) {

						if ( road.threat && ! threat ) continue;
						if ( road.safe && threat ) continue;
						const color = P[ road.color ], u = ( t - road.from ) / ( road.to - road.from );
						const pts = road.via.map( ( k ) => spots[ k ] );
						ctx.save();
						ctx.globalAlpha = road.alarm ? smoothstep( 0.2, 0.6, now.amygdala ) : 1;
						ctx.setLineDash( [ 3, 5 ] );
						ctx.beginPath();
						pts.forEach( ( p, i ) => i === 0 ? ctx.moveTo( p.x, p.y ) : ctx.lineTo( p.x, p.y ) );
						ctx.strokeStyle = withAlpha( color, u > 0 ? 0.7 : 0.25 );
						ctx.lineWidth = 1.6;
						ctx.stroke();
						ctx.setLineDash( [] );
						if ( u > 0 && u < 1.6 ) for ( let k = 0; k < 4; k ++ ) {

							const v = Math.min( 1, u - k * 0.08 );
							if ( v < 0 ) continue;
							const seg = v * ( pts.length - 1 ), i = Math.min( pts.length - 2, Math.floor( seg ) ), w = seg - i;
							const x = pts[ i ].x + ( pts[ i + 1 ].x - pts[ i ].x ) * w, y = pts[ i ].y + ( pts[ i + 1 ].y - pts[ i ].y ) * w;
							ctx.globalAlpha = ( 1 - k * 0.22 ) * ( u < 1 ? 1 : smoothstep( 1.6, 1, u ) ) * ( road.alarm ? smoothstep( 0.2, 0.6, now.amygdala ) : 1 );
							ctx.fillStyle = color;
							ctx.beginPath();
							ctx.arc( x, y, 4 - k * 0.6, 0, TAU );
							ctx.fill();

						}

						ctx.restore();

					}

					names( view, ctx, s.camera, 1 );
					label( ctx, 'eye', spots.eye.x, spots.eye.y + size, { color: P.text, size: labelSize( 13 ) } );
					// what the eye sees, coarse until the cortex has looked
					const ow = Math.min( a.w * 0.3, 150 );
					object( ctx, a.w - ow * 0.62, ow * 0.32, ow, smoothstep( ROUTE.cortex, ROUTE.known, t ), threat );
					write( ctx, t < ROUTE.known ? 'a shape on the path' : threat ? 'a snake' : 'a stick', a.w - ow * 0.62, ow * 0.32 + ow * 0.22, P.text, labelSize( 13 ) );
					ctx.restore();
					// the regions over the first 600 ms, and the heart over the next 20 seconds
					const g1 = { x: b.x, y: b.y, w: b.w, h: b.h * 0.5 }, g2 = { x: b.x, y: b.y + b.h * 0.5, w: b.w, h: b.h * 0.5 };
					early.frame( ctx, g1, 1 );
					const upto = Math.min( run.early.length, Math.floor( t / 2 ) + 1 );
					for ( const [ key, color ] of [[ 'cortex', P.c3 ], [ 'prefrontal', P.c2 ], [ 'amygdala', P.c5 ]] ) {

						ctx.beginPath();
						for ( let i = 0; i < upto; i ++ ) {

							const x = early.px( i ), y = early.py( run.early[ i ][ key ] );
							i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.strokeStyle = color;
						ctx.lineWidth = 2.5;
						ctx.stroke();

					}

					label( ctx, 'amygdala', early.box.x + early.box.w, early.box.y - size * 2.3, { color: P.c5, size, align: 'right', halo: 0 } );
					label( ctx, 'prefrontal', early.box.x + early.box.w - size * 5.4, early.box.y - size * 2.3, { color: P.c2, size, align: 'right', halo: 0 } );
					label( ctx, 'cortex', early.box.x + early.box.w - size * 11, early.box.y - size * 2.3, { color: P.c3, size, align: 'right', halo: 0, alpha: narrow() ? 0 : 1 } );
					heart.frame( ctx, g2, 1 );
					const beats = Math.min( run.late.length, clock < SPLIT ? 1 : Math.floor( clock / 100 ) + 1 );
					ctx.beginPath();
					for ( let i = 0; i < beats; i ++ ) {

						const x = heart.px( i ), y = heart.py( run.late[ i ] );
						i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

					}

					ctx.strokeStyle = P.c5;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					label( ctx, `${ Math.round( run.late[ Math.max( 0, beats - 1 ) ] ) } a minute`, heart.box.x + heart.box.w, heart.box.y - size * 2.3, { color: P.c5, size, align: 'right', halo: 0 } );

				}
			} );
			fig.segmented( seg, 'thing', [ 'A snake', 'A stick' ], { label: 'What is on the path' } );
			fig.slider( slider, 'control', { label: 'Prefrontal hold on the amygdala', color: P.c2, map: ( t ) => t * 1.5, unmap: ( v ) => v / 1.5, format: ( t ) => t < 0.15 ? 'barely any' : t < 0.5 ? 'weak, as in anxiety' : t < 0.8 ? 'as in a calm adult' : 'strong' } );
			return fig;

		}
	},
	{
		id: 'learn',
		title: 'Learning what to fear',
		text: 'Nobody is born afraid of the sound of a dentist\'s drill, and fear is learned in the <span class="naz-c5">amygdala</span>, where a sound and a pain reach the same neurons, the pain always making them fire and the sound at first through a synapse too weak to matter, but each time the <span class="naz-c0">sound</span> comes just before the <span class="naz-c5">shock</span>, its synapse is strengthened because it was active while the neurons fired, until the sound alone sets off the fear, and if the sound then keeps coming with no shock, the <span class="naz-c2">prefrontal cortex</span> learns to hold the amygdala back instead of the old synapse weakening, which is why, after a day\'s rest, the fear partly comes back, as Pavlov first saw in dogs and as experiments on rats have since traced to these synapses.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), learning = new Conditioning(), anim = { t: 1, shock: false, fear: 0 };
			const act = ( kind ) => {

				if ( kind === 2 ) {

					learning.rest();
					learning.trials.push( { rest: true } );
					anim.t = 1;

				} else {

					anim.fear = learning.trial( kind === 1 );
					anim.shock = kind === 1;
					anim.t = 0;

				}

				fig.wake();
				fig.invalidate();

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 1 ),
				animated: true,
				label: 'Neurons of the amygdala reached by a sound, a shock and the prefrontal cortex, beside a bar for how afraid each trial made the animal',
				update( f, dt ) {

					anim.t = Math.min( 1.6, anim.t + dt * 0.6 );

				},
				draw( f, ctx ) {

					const thin = narrow(), size = labelSize( 15 ), w = thin ? f.width : f.width * 0.5, h = thin ? f.height * 0.5 : f.height;
					const ax = w * 0.62, ay = h * 0.5, r = Math.min( w, h ) * 0.11;
					const fear = learning.fear(), sound = learning.tone, hold = learning.extinction;
					const glow = anim.t < 1 ? smoothstep( 0.35, 0.5, anim.t ) * smoothstep( 1, 0.8, anim.t ) * ( anim.shock ? 1 : anim.fear ) : 0;
					// the three inputs: the sound, the shock and the prefrontal cortex
					const inputs = [
						[ 'sound', P.c0, w * 0.1, h * 0.26, 2 + sound * 12, anim.t < 0.5 ],
						[ 'shock', P.c5, w * 0.1, h * 0.74, 10, anim.shock && anim.t > 0.3 && anim.t < 0.55 ],
						[ 'prefrontal', P.c2, ax, h * 0.08, 2 + hold * 12, false ]
					];
					for ( const [ name, color, x, y, width, moving ] of inputs ) {

						const ex = x === ax ? ax : ax - r * 1.05, ey = x === ax ? ay - r * 1.05 : ay + ( y - ay ) * 0.15;
						line( ctx, x, y, ex, ey, withAlpha( color, 0.85 ), 2.5 );
						ctx.fillStyle = color;
						ctx.beginPath();
						ctx.ellipse( ex, ey, width * 0.55, width * 0.55, 0, 0, TAU );
						ctx.fill();
						if ( moving ) {

							const u = name === 'sound' ? anim.t / 0.5 : ( anim.t - 0.3 ) / 0.25;
							ctx.beginPath();
							ctx.arc( x + ( ex - x ) * u, y + ( ey - y ) * u, 5, 0, TAU );
							ctx.fill();

						}

						label( ctx, name, x + ( x === ax ? 10 : 0 ), y + ( x === ax ? 0 : - size ), { color, size, align: x === ax ? 'left' : 'left' } );

					}

					ctx.beginPath();
					ctx.arc( ax, ay, r, 0, TAU );
					ctx.fillStyle = mix( '#E9CFC6', '#FF2E1F', glow );
					ctx.fill();
					ctx.strokeStyle = withAlpha( P.ink, 0.8 );
					ctx.lineWidth = 1.5;
					ctx.stroke();
					write( ctx, 'amygdala', ax, ay, P.text, size );
					label( ctx, `sound's synapse ${ Math.round( sound * 100 ) }%`, w * 0.1, h * 0.26 + size * 0.95, { color: P.muted, size: labelSize( 13 ), align: 'left', halo: 0 } );
					// how afraid the sound made the animal on each trial, as the share of the time it froze
					const bx = thin ? 40 : f.width * 0.56, by = thin ? h + size * 1.6 : size * 2.2, bw = thin ? f.width - 52 : f.width * 0.41, bh = thin ? f.height - h - size * 3.6 : f.height - size * 4.6;
					line( ctx, bx, by + bh, bx + bw, by + bh, withAlpha( P.ink, 0.5 ), 1 );
					line( ctx, bx, by, bx, by + bh, withAlpha( P.ink, 0.5 ), 1 );
					label( ctx, 'fear the sound brings, trial by trial', bx, by - size * 0.9, { color: P.text, size, align: 'left', halo: 0 } );
					const shown = learning.trials.slice( - 16 ), step = bw / 16;
					shown.forEach( ( trial, i ) => {

						const x = bx + i * step + step * 0.18;
						if ( trial.rest ) {

							line( ctx, x + step * 0.3, by, x + step * 0.3, by + bh, withAlpha( P.ink, 0.35 ), 1, [ 3, 3 ] );
							return;

						}

						const height = trial.fear * bh * ( i === shown.length - 1 ? smoothstep( 0, 0.4, anim.t ) : 1 );
						ctx.fillStyle = trial.shock ? P.c5 : P.c0;
						ctx.fillRect( x, by + bh - height, step * 0.64, height );

					} );
					label( ctx, `now ${ Math.round( fear * 100 ) }%`, bx + bw, by + size * 0.6, { color: P.c5, size, align: 'right', halo: 0 } );
					if ( shown.length === 0 ) write( ctx, 'press a button below', bx + bw / 2, by + bh / 2, P.muted, size );
					label( ctx, 'sound, then shock', bx, by + bh + size * 0.9, { color: P.c5, size: labelSize( 13 ), align: 'left', halo: 0 } );
					label( ctx, 'sound alone', bx + bw, by + bh + size * 0.9, { color: P.c0, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			// buttons that each run a trial, built in the place the article leaves for the figure's control
			const row = document.createElement( 'div' );
			row.className = 'naz-segmented';
			[ 'Sound alone', 'Sound, then shock', 'A day passes' ].forEach( ( text, i ) => {

				const b = document.createElement( 'button' );
				b.className = 'naz-segmented__item';
				b.type = 'button';
				b.textContent = text;
				b.addEventListener( 'click', () => act( i ) );
				row.appendChild( b );

			} );
			seg.appendChild( row );
			return fig;

		}
	}
];
