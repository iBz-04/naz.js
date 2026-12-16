// Spark plugs and injectors: what lights the mixture, what meters the fuel and when each cylinder fires.
import { Color, Group, Mesh, MeshBasicMaterial, TorusGeometry, Vector3 } from 'naz.js';
import {
	Figure, Section, Spray, ENGINE, STROKES, parts, palette, withAlpha, shade, label, labelSize, line, circle, project,
	smoothstep, fadeWindow, hash
} from 'naz.js/explain';
import { stage, engineStage, part, cycleSlider, turn, STEEL, DARK, IRON } from './common.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2, CYCLE = Math.PI * 4;
const PLASTIC = '#3B4048', RUBBER = '#3A3A3A';

// --- helpers ---------------------------------------------------------------------

const _v = /*@__PURE__*/ new Vector3();

/**
 * Where a point given in an object's own coordinates lands on the figure, in CSS pixels.
 *
 * @param {{width: number, height: number}} f - The figure, or the part of it the scene is drawn in.
 * @param {Object3D} object
 * @param {Camera} camera
 * @param {number} x
 * @param {number} y
 * @param {number} [z=0]
 * @return {{x: number, y: number}}
 */
function place( f, object, camera, x, y, z = 0 ) {

	return project( object.localToWorld( _v.set( x, y, z ) ), camera, f.width, f.height );

}

/**
 * A label joined to the point it names by a thin leader with a dot on the point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - The point named.
 * @param {number} y
 * @param {number} lx - Where the leader ends and the text starts.
 * @param {number} ly
 * @param {string} color
 * @param {number} [alpha=1]
 */
function callout( ctx, text, x, y, lx, ly, color, alpha = 1 ) {

	if ( alpha <= 0 ) return;
	const P = palette(), left = lx < x;
	ctx.save();
	ctx.globalAlpha *= alpha;
	line( ctx, x, y, lx, ly, withAlpha( P.ink, 0.5 ), 1 );
	circle( ctx, x, y, 2.4, P.ink );
	ctx.restore();
	label( ctx, text, lx + ( left ? - 6 : 6 ), ly, { color, size: labelSize( 16 ), align: left ? 'right' : 'left', alpha } );

}

/**
 * Draws a spark as a small jagged star, its points reshuffled by `seed`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r - Reach of the longest points, px.
 * @param {number} seed
 * @param {number} [alpha=1]
 */
function sparkle( ctx, x, y, r, seed, alpha = 1 ) {

	if ( alpha <= 0 ) return;
	ctx.save();
	ctx.globalAlpha *= alpha;
	circle( ctx, x, y, r * 1.5, 'rgba(255,196,64,0.22)' );
	ctx.beginPath();
	for ( let i = 0; i < 14; i ++ ) {

		const a = i / 14 * TAU + seed, d = i % 2 ? r * 0.32 : r * ( 0.6 + 0.4 * hash( seed + i ) );
		ctx.lineTo( x + d * Math.cos( a ), y + d * Math.sin( a ) );

	}

	ctx.closePath();
	ctx.fillStyle = '#FFF6C8';
	ctx.strokeStyle = '#F2A72E';
	ctx.lineWidth = 1.4;
	ctx.fill();
	ctx.stroke();
	ctx.restore();

}

// --- parts the library does not have yet --------------------------------------------

/**
 * The conductor that runs down the middle of a spark plug made by `parts.sparkPlugGeometry`,
 * from the terminal at the top to the tip of the centre electrode, and the resistor that
 * sits half way down it.
 *
 * @return {{core: BufferGeometry, resistor: BufferGeometry}}
 */
function sparkPlugCoreGeometry() {

	return {
		core: parts.revolve( [[ 0, 0.9 ], [ 1.1, 0.9 ], [ 1.1, 8.5 ], [ 1.7, 10 ], [ 1.7, 53.5 ], [ 0, 53.5 ]], 24 ),
		resistor: parts.revolve( [[ 0, 31 ], [ 2.3, 31 ], [ 2.3, 42 ], [ 0, 42 ]], 24 )
	};

}

/**
 * A solenoid fuel injector with its working parts, nozzle tip on the origin, spraying along -Y,
 * in the proportions of `parts.injectorGeometry`. The needle is drawn shut; lift it along +Y to
 * open the nozzle, and shorten the spring by the same amount.
 *
 * @return {Object<string, BufferGeometry>} `body` (nozzle, valve body and fuel tube in one piece of steel), `housing`
 *     (the plastic around the coil, with its plug socket), `coil`, `needle` (with its armature), `spring`, `stop`
 *     (the sleeve the spring pushes against) and `seals` (two O-rings). `userData.lift` on the needle is its travel.
 */
function injectorPartsGeometry() {

	const body = parts.revolve( [
		[ 0.5, 0 ], [ 1.6, 0 ], [ 2.6, 1.2 ], [ 2.6, 9 ], [ 4.4, 10 ], [ 4.4, 16 ], [ 3.5, 16.3 ], [ 3.5, 18.7 ], [ 4.4, 19 ], [ 4.4, 24 ], [ 6.2, 25 ], [ 6.2, 27 ], [ 4.4, 27 ],
		[ 4.4, 45.5 ], [ 5, 46 ], [ 5, 50.8 ], [ 4.1, 51.1 ], [ 4.1, 53.9 ], [ 5, 54.2 ], [ 5, 58 ], [ 4, 59 ], [ 2.2, 59 ],
		[ 2.2, 40.2 ], [ 3.7, 40.2 ], [ 3.7, 30.4 ], [ 1.5, 29.4 ], [ 1.5, 2.2 ], [ 0.5, 1 ], [ 0.5, 0 ]
	], 40 );
	// the socket for the plug that brings the current, leaning away from the body
	const socket = parts.extrude( parts.polygon( [[ - 7, 30 ], [ - 17.5, 35.5 ], [ - 21, 44 ], [ - 15, 46.6 ], [ - 12.6, 41 ], [ - 7, 44 ]] ), 9, { chamfer: 0.8 } );
	const housing = parts.assemble( [ parts.revolve( [[ 4.4, 27 ], [ 7.6, 27 ], [ 8.4, 28 ], [ 8.4, 44 ], [ 7.4, 45.5 ], [ 4.4, 45.5 ], [ 4.4, 27 ]], 40 ), socket ] );
	const needle = parts.revolve( [[ 0, 0.75 ], [ 0.4, 0.95 ], [ 1, 1.7 ], [ 1, 31.2 ], [ 3.5, 31.2 ], [ 3.5, 38.6 ], [ 3.1, 39 ], [ 2, 39 ], [ 2, 36.6 ], [ 0, 36.6 ]], 32 );
	needle.userData.lift = 0.9;
	const ring = ( r, y ) => parts.finish( new TorusGeometry( r, 1.25, 10, 40 ).rotateX( Math.PI / 2 ).translate( 0, y, 0 ), 60 );
	return {
		body, housing, needle,
		coil: parts.revolve( [[ 4.9, 30.6 ], [ 7.3, 30.6 ], [ 7.3, 43 ], [ 4.9, 43 ], [ 4.9, 30.6 ]], 40 ),
		spring: parts.springGeometry( { radius: 1.35, wire: 0.42, length: 12.4, turns: 7 } ),
		stop: parts.revolve( [[ 1.1, 49 ], [ 2.2, 49 ], [ 2.2, 54 ], [ 1.1, 54 ], [ 1.1, 49 ]], 24 ),
		seals: parts.assemble( [ ring( 4.7, 17.5 ), ring( 5.3, 52.5 ) ] )
	};

}

export const figures = [
	{
		id: 'spark-plug',
		title: 'The spark plug',
		text: 'A spark plug is cut in half here to show the <span class="naz-c5">centre electrode</span> that runs right through it, wrapped in a ceramic <span class="naz-c0">insulator</span> so that the high voltage fed in at the top cannot leak into the steel <span class="naz-c2">shell</span> that screws into the head, which leaves it no way to earth except to jump the small gap at the tip as a spark.',
		controls: [],
		build( container ) {

			const P = palette(), { scene, root, camera, control, frame } = stage( { euler: [ 0.14, - 0.6, 0 ] } );
			const g = parts.sparkPlugGeometry(), inner = sparkPlugCoreGeometry(), section = new Section( root ), centre = new Vector3( 0, 30, 0 );
			const shell = part( g.shell, P.c2 ), insulator = part( g.insulator, P.c0 ), electrode = part( g.electrode, P.c5 ), core = part( inner.core, P.c5 ), resistor = part( inner.resistor, DARK );
			root.add( shell, insulator, electrode, core, resistor );
			// the later a part is added, the more of the cut it claims where two overlap
			section.add( shell, { angle: 45, spacing: 2.4 } ).add( insulator, { angle: - 45, spacing: 2.4 } ).add( electrode, { angle: 45, spacing: 1.2 } ).add( core, { angle: 45, spacing: 1.2 } ).add( resistor, { angle: - 45, spacing: 1 } );
			return new Figure( container, {
				aspect: 0.86,
				animated: true,
				control,
				label: 'A spark plug cut in half, with a spark jumping the gap between its electrodes',
				draw( f, ctx ) {

					frame( f, 38, centre );
					section.update();
					f.renderScene( scene, camera );

					const k = f.height / 76, size = labelSize( 16 ), floor = f.height - size, axis = place( f, root, camera, 0, 30 ).x;
					const left = Math.max( axis - 21 * k, size * 6 ), right = Math.min( axis + 20 * k, f.width - size * 9.5 );
					let p = place( f, root, camera, 0, 58 );
					callout( ctx, 'terminal', p.x, p.y, left, p.y, P.text );
					p = place( f, root, camera, 3, 46 );
					callout( ctx, 'insulator', p.x, p.y, right, p.y, shade( P.c0, 0.8 ) );
					p = place( f, root, camera, - 7, 28.5 );
					callout( ctx, 'shell', p.x, p.y, left, p.y, shade( P.c2, 0.85 ) );
					p = place( f, root, camera, 0, 20 );
					callout( ctx, 'centre electrode', p.x, p.y, right, p.y, P.c5 );
					p = place( f, root, camera, 5.1, 0.6 );
					callout( ctx, 'earth electrode', p.x, p.y, right, Math.min( p.y + 2 * k, floor ), P.c5 );

					// the spark crosses the gap for a part of every second, and never the same way twice
					const beat = f.time % 1, flick = Math.floor( f.time * 24 );
					if ( f.playing && beat < 0.3 && hash( flick ) > 0.2 ) {

						const a = place( f, root, camera, 0, 0.9 ), b = place( f, root, camera, 0, 0 );
						sparkle( ctx, ( a.x + b.x ) / 2, ( a.y + b.y ) / 2, 1.5 * k, flick );
						p = place( f, root, camera, - 4.5, - 1.5 );
						label( ctx, 'spark', Math.max( p.x, size * 2 ), Math.min( p.y, floor ), { color: '#D98A12', size, align: 'right' } );

					}

				}
			} );

		}
	},
	{
		id: 'injector',
		title: 'The fuel injector',
		text: 'An injector is a valve worked by an electromagnet, in which fuel under pressure fills the body and is held back by a <span class="naz-c0">needle</span> that a small <span class="naz-c3">spring</span> presses onto its seat in the nozzle, until current is sent through the <span class="naz-c2">coil</span> and its pull lifts the needle for a few thousandths of a second, and the longer it is held up the more fuel sprays out.',
		controls: [],
		build( container ) {

			const P = palette(), { scene, root, camera, control, frame } = stage( { euler: [ 0.1, - 0.42, 0 ] } );
			const g = injectorPartsGeometry(), injector = new Group(), section = new Section( injector ), centre = new Vector3( - 9, 11, 0 ), LIFT = g.needle.userData.lift;
			const resting = new Color( P.c2 ).lerp( new Color( '#8C8C8C' ), 0.7 ), live = new Color( P.c2 );
			const body = part( g.body, STEEL ), housing = part( g.housing, PLASTIC ), coil = part( g.coil, resting ), needle = part( g.needle, P.c0 );
			const spring = part( g.spring, P.c3, { threshold: 80 } ), stop = part( g.stop, DARK ), seals = part( g.seals, RUBBER ), spray = new Spray( { reach: 36, spread: 9 } );
			spring.position.y = 36.6;
			injector.add( body, housing, coil, needle, spring, stop, seals, spray );
			injector.rotation.z = 0.7;
			root.add( injector );
			section.add( body, { angle: 45, spacing: 1.6 } ).add( housing, { angle: - 45, spacing: 2.2 } ).add( coil, { angle: 90, spacing: 0.8, contrast: 0.3 } ).add( needle, { angle: - 45, spacing: 1.2 } ).add( stop, { angle: - 45, spacing: 1 } ).add( seals, { angle: 45, spacing: 0.8 } );
			return new Figure( container, {
				aspect: 1,
				animated: true,
				control,
				label: 'A fuel injector cut in half: its coil is switched on, the needle lifts off its seat and fuel sprays from the nozzle',
				draw( f, ctx ) {

					// one injection every second and a half: current on, needle up, fuel out, current off
					const beat = ( f.time % 1.5 ) / 1.5, on = fadeWindow( beat, 0.14, 0.56, 0.04 ), up = LIFT * fadeWindow( beat, 0.16, 0.6, 0.05 );
					coil.material.color.copy( resting ).lerp( live, on );
					needle.position.y = up;
					spring.position.y = 36.6 + up;
					spring.scale.y = ( 12.4 - up ) / 12.4;
					spray.progress = Math.max( 0, ( beat - 0.18 ) / 0.5 ) * 1.5;
					frame( f, 47, centre );
					section.update();
					f.renderScene( scene, camera );

					const k = f.height / 94, size = labelSize( 16 ), top = size, floor = f.height - size;
					let p = place( f, injector, camera, 6.2, 38 );
					callout( ctx, 'coil', p.x, p.y, Math.min( p.x + 13 * k, f.width - size * 3 ), Math.max( p.y - 9 * k, top ), shade( P.c2, 0.85 ) );
					p = place( f, injector, camera, 0, 45 );
					callout( ctx, 'spring', p.x, p.y, Math.min( p.x + 17 * k, f.width - size * 4 ), Math.max( p.y - 13 * k, top ), P.c3 );
					p = place( f, injector, camera, 0, 14 );
					callout( ctx, 'needle', p.x, p.y, Math.min( p.x + 15 * k, f.width - size * 4 ), Math.max( p.y - 9 * k, top ), shade( P.c0, 0.8 ) );
					p = place( f, injector, camera, - 4.6, 4 );
					callout( ctx, 'nozzle', p.x, p.y, Math.max( p.x - 12 * k, size * 4 ), Math.min( p.y + 6 * k, floor ), P.text );
					label( ctx, 'current on', f.width - size * 0.8, floor, { color: shade( P.c2, 0.85 ), size: labelSize( 18 ), align: 'right', alpha: on } );

				}
			} );

		}
	},
	{
		id: 'plugs-and-injectors',
		title: 'Plugs and injectors in the head',
		text: 'Each cylinder gets one of each, and as you move the slider the four <span class="naz-c5">spark plugs</span> drop down deep wells in the top of the head until their tips reach the combustion chambers, and the four <span class="naz-c3">injectors</span> slide in at a slant from the intake side so that each one sprays along its port at the back of the intake valve.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), E = ENGINE, { scene, root, camera, control, frame } = stage( { euler: [ 0.52, - 0.72, 0 ] } );
			const head = part( parts.cylinderHeadGeometry( { cylinders: 4, valves: 2, bore: E.bore } ), IRON, { silhouettes: false } ), centre = new Vector3( 34, 96, 0 );
			// the head is drawn as a ghost, so that the plugs can be followed down their wells: a first pass lays
			// down its depth alone, then its nearest surfaces are washed thinly over whatever is inside, and
			// its edges are inked last so that the hidden ones stay hidden
			const veil = new Mesh( head.geometry, new MeshBasicMaterial( { colorWrite: false, transparent: true } ) );
			veil.renderOrder = 4;
			head.renderOrder = 5;
			head.material.transparent = true;
			head.material.uniforms.opacity.value = 0.5;
			for ( const edges of head.children ) {

				edges.renderOrder = 6;
				edges.material.transparent = true;

			}

			root.add( veil, head );
			const plugG = parts.sparkPlugGeometry(), injectorG = parts.injectorGeometry(), SLANT = 62 * DEG;
			const plugs = [], injectors = [];
			for ( let i = 0; i < 4; i ++ ) {

				const z = ( 1.5 - i ) * E.pitch, plug = new Group(), injector = new Group(); // cylinder one is at the front
				plug.add( part( plugG.shell, P.c5 ), part( plugG.insulator, '#F4F4F4' ), part( plugG.electrode, DARK ) );
				plug.position.z = injector.position.z = z;
				injector.add( part( injectorG.body, STEEL ), part( injectorG.coil, P.c3 ) );
				injector.rotation.z = - SLANT;
				root.add( plug, injector );
				plugs.push( plug );
				injectors.push( injector );

			}

			const fig = new Figure( container, {
				aspect: 1.15,
				control,
				label: 'Four spark plugs and four fuel injectors being fitted to a cylinder head one after another',
				params: { t: 0 },
				draw( f ) {

					const t = f.params.t;
					for ( let i = 0; i < 4; i ++ ) {

						const dropped = smoothstep( i * 0.105, i * 0.105 + 0.26, t ), slid = smoothstep( ( i + 4 ) * 0.105, ( i + 4 ) * 0.105 + 0.26, t );
						plugs[ i ].position.y = 14 + 118 * ( 1 - dropped );
						// an injector goes in along its own axis
						const out = 78 * ( 1 - slid );
						injectors[ i ].position.x = 58 + out * Math.sin( SLANT );
						injectors[ i ].position.y = 40 + out * Math.cos( SLANT );

					}

					frame( f, 212, centre );
					f.renderScene( scene, camera );

				}
			} );
			fig.slider( sliderEl, 't', { label: 'Assembly', value: 0, color: P.c5, format: ( t ) => `${ Math.round( t * 100 ) } percent fitted` } );
			return fig;

		}
	},
	{
		id: 'firing-order',
		title: 'The firing order',
		text: 'The four cylinders take turns, so that at any moment one of them is on each of the four strokes and a <span class="naz-c5">power</span> stroke begins every half turn of the crankshaft, and the strip under the engine shows that they fire in the order one, three, four, two rather than straight down the row, which spreads the pushes evenly along the crankshaft.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), E = ENGINE;
			const { engine, scene, root, camera, control, frame } = engineStage( { cylinders: 4, castings: false, injectors: true }, { euler: [ 0.3, 0.85, 0 ] } );
			const area = { width: 0, height: 0 }, tones = [ P.c3, P.c0, P.c5, '#9AA0A6' ], names = [ '1', '2', '3', '4' ];
			// row n of the strip is cylinder n + 1, counted from the front of the engine where the timing belt is
			const index = ( n ) => 3 - n;
			// the stroke each cylinder is on during each half turn of the two-turn cycle
			const plan = names.map( ( _, n ) => [ 0, 1, 2, 3 ].map( ( q ) => Math.floor( ( ( ( q + 0.5 ) * Math.PI + engine.cylinders[ index( n ) ].cycle ) / Math.PI % 4 + 4 ) % 4 ) ) );
			const fig = new Figure( container, {
				aspect: 0.82,
				animated: true,
				control,
				label: 'A four-cylinder engine running, above a strip that shows the stroke each cylinder is on and which one is firing',
				params: { angle: 0 },
				update: ( f, dt ) => turn( f, dt, 1.5 ),
				draw( f, ctx ) {

					const size = labelSize( 15 ), row = Math.round( size * 1.55 ), strip = row * 4 + size * 2.2, W = f.width, angle = f.params.angle;
					area.width = W;
					area.height = f.height - strip;
					engine.pose( angle, f.time );
					frame( area );
					f.renderScene( scene, camera, 0, 0, area.width, area.height );

					// a number over each cylinder, and a spark at the plug of the one that has just fired
					for ( let n = 0; n < 4; n ++ ) {

						const i = index( n ), z = engine.cylinders[ i ].z, cycle = engine.cycle( i ), firing = engine.stroke( i ) === 2;
						const p = place( area, root, camera, 0, E.deck + 178, z ), tip = place( area, root, camera, 0, E.deck + 13, z );
						label( ctx, names[ n ], p.x, Math.max( p.y, size ), { color: firing ? P.c5 : P.muted, size: labelSize( 18 ), weight: 600 } );
						sparkle( ctx, tip.x, tip.y, 10, Math.floor( f.time * 24 ), fadeWindow( cycle, E.ignition - 0.03, E.ignition + 0.5, 0.03 ) );

					}

					// the strip: one row for each cylinder, one block for each stroke of the cycle
					const left = 60, x0 = left + size * 1.8, x1 = W - size * 7.4, w = ( x1 - x0 ) / 4, y0 = f.height - row * 4 - size * 0.6, now = x0 + ( x1 - x0 ) * angle / CYCLE;
					label( ctx, 'cylinder', left, y0 - size * 0.9, { color: P.muted, size: labelSize( 13 ), weight: 400, align: 'left', halo: 0 } );
					label( ctx, 'two turns of the crankshaft', ( x0 + x1 ) / 2, y0 - size * 0.9, { color: P.muted, size: labelSize( 13 ), weight: 400, halo: 0 } );
					for ( let n = 0; n < 4; n ++ ) {

						const y = y0 + n * row, stroke = engine.stroke( index( n ) ), firing = stroke === 2;
						label( ctx, names[ n ], left + size * 0.7, y + row / 2, { color: firing ? P.c5 : P.text, size, weight: 600, halo: 0 } );
						for ( let q = 0; q < 4; q ++ ) {

							const s = plan[ n ][ q ], current = angle >= q * Math.PI && angle < ( q + 1 ) * Math.PI;
							ctx.fillStyle = withAlpha( tones[ s ], current ? 1 : 0.3 );
							ctx.beginPath();
							ctx.roundRect( x0 + q * w + 1.5, y + 2, w - 3, row - 4, 3 );
							ctx.fill();

						}

						label( ctx, STROKES[ stroke ], x1 + size * 0.7, y + row / 2, { color: firing ? P.c5 : P.text, size, weight: firing ? 600 : 400, align: 'left', halo: 0 } );
						if ( firing ) sparkle( ctx, W - size * 1.1, y + row / 2, size * 0.5, n );

					}

					line( ctx, now, y0 - 3, now, y0 + row * 4 + 3, P.ink, 1.6 );

				}
			} );
			cycleSlider( fig, angleEl, P.c5 );
			return fig;

		}
	}
];
