// The breaker as a whole: in your hand with its published ratings, clipped into a row on a rail in a small consumer unit,
// taken apart with every part named, and, closing the article, cut open with the current running through it and a fault
// that trips it.
import { Group, Quaternion, Euler, Vector3 } from 'naz.js';
import { Figure, Projection, circle, inkedMesh, labelSize, palette, parts, reading, sculpt, smoothstep, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { BIMETAL, BreakerModel, MAGNETIC, MCB, RATINGS, deflection, heat } from './model.js';

/** How much faster than the breaker's own time the slow trip runs in the closing figure. */
const SPEED = 10;

/** How long the trip takes to play out in the closing figure, seconds; the real one is over in a few milliseconds. */
const TRIP = 2.4;

/** Readings in a column from the top, at the left or, with `align` 'right', at the right: [ text, colour ] pairs. */
function readings( ctx, rows, x = 12, size = labelSize( 15 ), align = 'left' ) {

	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], x, size * ( 1.1 + 0.75 * i ), rows[ i + 1 ], size, align );

}

/** Orientation of the root that stands the breaker up, terminal 1 at the top and its front towards you, turned by `turn` and tipped by `tip`. */
const upright = ( turn, tip = 0.2 ) => new Quaternion().setFromEuler( new Euler( tip, turn, Math.PI / 2 ) );

/** Orientation that lays the breaker on its side seen from −Y, front up and terminal 2 on the left, tipped and turned a little. */
const side = ( tip, turn ) => new Quaternion().setFromEuler( new Euler( - Math.PI / 2 + tip, turn, 0, 'YXZ' ) );

/**
 * A small consumer unit with its front cover off, modelled plainly: a back and four walls, a top-hat rail of the standard
 * 35 × 7.5 mm section with room for `modules` devices, a pin busbar along the lower terminals of the first `count` places
 * with its feed, and a wire out of each upper terminal. Every size is assumed except the rail's section and the module
 * pitch, which are standard.
 *
 * @param {number} count - Breakers in the row, from the left.
 * @param {number} modules - Places on the rail.
 * @return {{group: Group, places: Array<number>, width: number}} `places` gives the Y of each place, left to right.
 */
function consumerUnit( count, modules ) {

	const group = new Group(), part = ( g, color, o ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, o ) );
	const half = modules * RATINGS.pitch / 2, W = half + 16, x0 = - 40, x1 = 130, zb = - 9.5, zf = 40;
	const places = [];
	for ( let i = 0; i < modules; i ++ ) places.push( half - RATINGS.pitch * ( i + 0.5 ) ); // +Y is on the left seen from the front
	const box = ( a0, a1, b0, b1, z0, z1, chamfer = 0 ) => parts.extrude( parts.polygon( [[ a0, b0 ], [ a1, b0 ], [ a1, b1 ], [ a0, b1 ]] ), z1 - z0, { chamfer } ).translate( 0, 0, ( z0 + z1 ) / 2 );
	// back and walls
	group.add( part( parts.assemble( [
		box( x0, x1, - W, W, zb, zb + 2, 0.4 ),
		box( x0, x0 + 2, - W, W, zb + 2, zf, 0.3 ), box( x1 - 2, x1, - W, W, zb + 2, zf, 0.3 ),
		box( x0 + 2, x1 - 2, - W, - W + 2, zb + 2, zf, 0.3 ), box( x0 + 2, x1 - 2, W - 2, W, zb + 2, zf, 0.3 )
	] ), '#E6E6E1' ) );
	// the rail: two lips the breakers hook on, two webs and the base against the back, 1 mm steel
	const r0 = MCB.rail.centre - MCB.rail.width / 2, r1 = MCB.rail.centre + MCB.rail.width / 2;
	const profile = [[ r0, - 1 ], [ r0 + 4.5, - 1 ], [ r0 + 4.5, - 7.5 ], [ r1 - 4.5, - 7.5 ], [ r1 - 4.5, - 1 ], [ r1, - 1 ], [ r1, 0 ], [ r1 - 5.5, 0 ], [ r1 - 5.5, - 6.5 ], [ r0 + 5.5, - 6.5 ], [ r0 + 5.5, 0 ], [ r0, 0 ]];
	group.add( part( parts.extrude( parts.polygon( profile ), 2 * half + 6, { chamfer: 0.2 } ).rotateX( Math.PI / 2 ), '#C3C8CC' ) );
	// the pin busbar: a copper bar in a grey sleeve below the row, with a pin 1.5 mm thick into each lower terminal
	const y0 = places[ count - 1 ] - 10, y1 = places[ 0 ] + 10, pins = [];
	for ( let i = 0; i < count; i ++ ) pins.push( box( - 6, 9, places[ i ] - 2.5, places[ i ] + 2.5, 15.5, 17.0, 0.2 ) );
	group.add( part( parts.assemble( [ box( - 7.5, - 5.5, y0 + 1, y1 - 1, 13.5, 20.5, 0.3 ), ...pins ] ), '#C98552' ) );
	group.add( part( box( - 11, - 7, y0, y1, 11, 23, 0.8 ), '#8D9195' ) );
	// the feed into the busbar and the wire out of each upper terminal, brown for the line
	const wire = ( pts ) => sculpt.sweep( sculpt.smoothPath( pts, 8 ), 1.4, { around: 10 } );
	const runs = [ wire( [[ - 9, y1 - 1, 17 ], [ - 9, y1 + 4, 17 ], [ - 22, W - 7, 8 ], [ x0 + 3, W - 7, 2 ]] ) ];
	for ( let i = 0; i < count; i ++ ) {

		const y = places[ i ];
		runs.push( wire( [[ 84, y, 17 ], [ 96, y, 17 ], [ 108, y, 9 ], [ 120, y * 0.7, 3 ], [ x1 - 3, y * 0.6, 1 ]] ) );

	}

	group.add( part( parts.assemble( runs ), '#7A4E2D', { threshold: 70 } ) );
	return { group, places, width: W };

}

export const figures = [
	{
		id: 'mcb-hand',
		title: 'The breaker in your hand',
		text: 'This is a Siemens 5SL6116-6, the breaker that guards an ordinary socket circuit, 90 millimetres long, 17.5 wide and 76 deep with the clip at its back, weighing 115 grams and rated for <span class="naz-c3">16 amps</span> at 230 or 400 volts with characteristic B and a breaking capacity of 6,000 amps, and because its own resistance is 7.6 milliohms the current you set turns into a little <span class="naz-c1">heat</span> inside it, 1.9 watts at its full rating.',
		controls: [ 'slider' ],
		build( container, ampsEl ) {

			const P = palette(), s = stage(), mcb = new BreakerModel();
			s.control.quaternion.copy( upright( - 0.62 ) );
			s.root.add( mcb.root );
			const keep = keeper( mcb.root, mcb.centre );
			const amps = reading( '{0} A through it', 1 ), loss = reading( '{0} W of heat', 2 ), drop = reading( '{0} mV across it', 0 );
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				control: s.control,
				label: 'The Siemens 5SL6116-6 circuit breaker, which can be turned, with its ratings and the heat a chosen current makes in it',
				params: { amps: 16 },
				draw( f, ctx ) {

					s.frame( f, keep( f ), mcb.centre );
					f.renderScene( s.scene, s.camera );
					const I = f.params.amps, size = labelSize( 14 );
					readings( ctx, [ 'In 16 A, characteristic B', P.c3, 'Icn 6,000 A, class 3', P.text, '230/400 V, 115 g', P.text ], 12, size );
					const y = f.height - size * 3.6;
					write( ctx, amps( I ), 12, y, P.c3, size, 'left' );
					write( ctx, loss( I * I * RATINGS.resistance ), 12, y + size * 1.4, P.c1, size, 'left' );
					write( ctx, drop( I * RATINGS.resistance * 1000 ), 12, y + size * 2.8, P.text, size, 'left' );

				}
			} );
			fig.model = mcb;
			fig.slider( ampsEl, 'amps', { label: 'Current through the breaker', map: ( t ) => t * 16, unmap: ( x ) => x / 16, format: ( t ) => `${ ( t * 16 ).toFixed( 1 ) } A`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'mcb-rail',
		title: 'In the consumer unit',
		text: 'In a consumer unit, shown here with its cover off, it clips onto a 35 millimetre steel rail in a row of breakers 18 millimetres apart, fed from below by a pin busbar that runs along their lower terminals while each upper terminal carries the line out to its own circuit, and when you switch its handle down the window above the handle shows <span class="naz-c2">green and reads O-OFF</span>, while switched up it shows <span class="naz-c5">red and reads I-ON</span>.',
		controls: [ 'segmented' ],
		build( container, switchEl ) {

			const P = palette(), s = stage(), count = 4, unit = consumerUnit( count, 6 ), row = [], subject = 1;
			s.control.quaternion.copy( upright( - 0.5, 0.3 ) );
			s.root.add( unit.group );
			for ( let i = 0; i < count; i ++ ) {

				const m = new BreakerModel( { rating: [ 'B16', 'B16', 'B10', 'B16' ][ i ], order: [ '5SL6116-6', '5SL6116-6', '5SL6110-6', '5SL6116-6' ][ i ] } );
				m.root.position.y = unit.places[ i ];
				unit.group.add( m.root );
				row.push( m );

			}

			const middle = new Vector3( 45, 0, 18 ), keep = keeper( unit.group, middle ), mcb = row[ subject ], ys = mcb.root.position.y;
			const names = columns( [
				[ '35 mm rail', unit.group, MCB.rail.centre + 15, unit.places[ 5 ], - 0.5 ],
				[ 'pin busbar', unit.group, - 9, unit.places[ 3 ], 23 ],
				[ 'line out to its circuit', unit.group, 108, ys, 10 ],
				[ 'the 5SL6116-6', unit.group, 60, ys - 3, MCB.face ],
				[ 'its handle', unit.group, 27, ys + 6, 69 ]
			] );
			const on = reading( 'circuit on' ), off = reading( 'circuit off' );
			let shown = 1;
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				animated: true,
				control: s.control,
				label: 'A row of four breakers on a rail in a small consumer unit with its cover off, the second switched on or off',
				params: { on: 1 },
				update( f, dt ) {

					shown += Math.sign( f.params.on - shown ) * Math.min( Math.abs( f.params.on - shown ), dt / 0.35 );

				},
				draw( f, ctx ) {

					mcb.handle( smoothstep( 0, 1, shown ) );
					s.frame( f, keep( f ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, 1 );
					readings( ctx, f.params.on ? [ on(), P.c5 ] : [ off(), P.c2 ] );

				}
			} );
			fig.model = mcb;
			fig.segmented( switchEl, 'on', [ 'Off', 'On' ], { label: 'Handle of the second breaker', index: 1 } );
			return fig;

		}
	},
	{
		id: 'mcb-apart',
		title: 'Taking it apart',
		text: 'Slide it apart and the cover half lifts off the rivets to show how the parts lie in the other half, the terminals at each end, the coil with its plunger, the contacts and the stack of steel plates under it, the latch, the spring and the bimetal, and since the maker publishes no drawing of the inside, the names marked with a star are placed and sized from the maker\'s cutaway rendering, those with a dagger are assumed, and the rest come from the maker\'s drawing and photographs.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage(), mcb = new BreakerModel(), G = mcb.groups;
			s.control.quaternion.copy( side( 0.5, 0.55 ) );
			s.root.add( mcb.root );
			const middle = new Vector3().copy( mcb.centre ), keep = keeper( mcb.root, middle );
			// the ball around the parts once they are out, measured without the cover, which has faded away by then
			mcb.explode( 1 );
			mcb.root.remove( G.cover );
			const far = new Vector3( 45, - 20, 34 ), apart = keeper( mcb.root, far );
			mcb.root.add( G.cover );
			mcb.explode( 0 );
			const names = columns( [
				[ 'case half', G.base, 58, 1, MCB.face - 1 ],
				[ 'rail clip', G.slider, 6, 0, - 6 ],
				[ 'handle', G.handle, MCB.pivot[ 0 ] - 7, 0, 70 ],
				[ 'terminal 2*', G.terminal2, 9, - 4.5, 14 ],
				[ 'coil*', G.coil, 36, - 4, 44 ],
				[ 'plunger*', G.plunger, 25, - 2, 41.5 ],
				[ '13 arc plates*', G.chute, 30, - 6, 16 ],
				[ 'lower runner*', G.lowerRunner, 40, - 4.5, 3.5 ],
				[ 'fixed contact*', G.fixed, 49.5, - 2.5, 33 ],
				[ 'contacts†', G.carrier, 55, - 3.4, 36 ],
				[ 'latch†', G.latch, 63.5, - 0.6, 49 ],
				[ 'spring†', G.spring, 45, 0, 53 ],
				[ 'trip bar†', G.tripBar, 66, - 1.2, 43 ],
				[ 'braid*', G.braid, 64, - 0.8, 36 ],
				[ 'bimetal†', G.bimetal, 68.8, - 2.5, 30 ],
				[ 'terminal 1*', G.terminal1, 81, - 4.5, 14 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The breaker taken apart, its cover half lifted off and every part out of the other half and named',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = f.params.t;
					mcb.explode( t );
					const k = smoothstep( 0.1, 1, t );
					middle.lerpVectors( mcb.centre, far, k );
					s.frame( f, keep( f, 0, apart, k ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.55, 0.85, t ) );

				}
			} );
			fig.model = mcb;
			fig.slider( sliderEl, 't', { label: 'How far the breaker is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'mcb-inside',
		title: 'Inside, as it trips',
		text: 'Here the breaker lies open with its <span class="naz-c1">current</span> running in at the lower terminal, round the seven turns of the coil, across the closed contacts and down the bimetal to the upper terminal, and as you raise the fault current past 1.3 times its rating, a threshold fitted to the maker\'s curve, the <span class="naz-c5">bimetal</span> warms and bends until it trips the latch, here ten times faster than it would, while from four times its rating, the middle of the band the maker allows, the coil throws its plunger at once, and either way the contacts fly apart, the <span class="naz-c0">arc</span> is driven into the plates and the handle falls to off, slowed down here so that you can follow it.',
		controls: [ 'slider' ],
		build( container, faultEl ) {

			const P = palette(), s = stage(), mcb = new BreakerModel(), view = new Projection(), point = new Vector3();
			s.control.quaternion.copy( side( 0.22, 0.12 ) );
			s.root.add( mcb.root );
			const keep = keeper( mcb.root, mcb.centre );
			mcb.cut( true );
			const sim = { rise: 0, phase: 'on', t: 0, by: 'none', flow: 0 };
			const amps = reading( '{0} A, {1} × rated', 0, 2 ), bend = reading( 'bimetal {0} % to trip', 0 ), turns = reading( 'coil {0} ampere-turns', 0 );
			const tipMove = reading( 'its tip moved {0} mm', 2 );
			const map = ( t ) => 0.5 * Math.pow( 20, t ), unmap = ( m ) => Math.log( m / 0.5 ) / Math.log( 20 );
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				animated: true,
				control: s.control,
				fixedStep: 1 / 120,
				label: 'The breaker cut open with current flowing through its parts, tripping when the fault current is raised',
				params: { multiple: 0.75 },
				step( f, h ) {

					const m = f.params.multiple;
					if ( sim.phase === 'on' ) {

						sim.flow += h * ( 6 + 14 * Math.min( m, 4 ) );
						const hot = heat( sim, m, h * SPEED );
						if ( m >= MAGNETIC.pickup.B || hot ) {

							sim.phase = 'tripping';
							sim.t = 0;
							sim.by = hot && m < MAGNETIC.pickup.B ? 'bimetal' : 'coil';

						}

					} else {

						heat( sim, 0, h * SPEED );
						sim.t += h;
						if ( sim.phase === 'tripping' && sim.t > TRIP ) {

							sim.phase = 'off';
							sim.t = 0;

						} else if ( sim.phase === 'off' && sim.t > 2.4 ) {

							sim.phase = 'closing';
							sim.t = 0;

						} else if ( sim.phase === 'closing' && sim.t > 0.6 ) {

							sim.phase = 'on';
							sim.t = 0;

						}

					}

				},
				draw( f, ctx ) {

					const m = f.params.multiple, size = labelSize( 14 );
					if ( sim.phase === 'on' ) mcb.handle( 1 ).plunge( 0 ).arc( 0, 0 );
					else if ( sim.phase === 'tripping' ) {

						// the coil strikes at once and the arc runs right into the plates; a slow trip at a few times the rating
						// draws a smaller arc that goes out before it gets far
						const t = Math.min( 1, sim.t / TRIP ), coil = sim.by === 'coil', reach = coil ? 1 : 0.4;
						mcb.trip( t ).plunge( coil ? smoothstep( 0, 0.04, t ) * ( 1 - smoothstep( 0.45, 0.8, t ) ) : 0 );
						const run = smoothstep( 0.1, coil ? 0.7 : 0.45, t ), level = Math.min( 1, 0.3 + m / 6 ) * smoothstep( 0.1, 0.13, t ) * ( 1 - smoothstep( coil ? 0.68 : 0.38, coil ? 0.78 : 0.48, t ) );
						mcb.arc( level, reach * run );

					} else if ( sim.phase === 'off' ) mcb.trip( 1 ).plunge( 0 ).arc( 0, 0 );
					else mcb.handle( smoothstep( 0, 1, sim.t / 0.6 ) );
					mcb.bend( Math.min( sim.rise, 1.05 ) ).heat( sim.rise );
					s.frame( f, keep( f ), mcb.centre );
					f.renderScene( s.scene, s.camera );
					// the current, as dots that run along its path while the contacts are closed
					if ( sim.phase === 'on' ) {

						view.set( f, mcb.root, s.camera );
						const gap = 5, n = Math.floor( mcb.pathLength / gap );
						for ( let i = 0; i < n; i ++ ) {

							mcb.pointAt( i * gap + sim.flow % gap, point );
							const behind = point.y > 0.5 ? 0.35 : 1;
							ctx.globalAlpha = behind;
							circle( ctx, view.x( point.x, point.y, point.z ), view.y( point.x, point.y, point.z ), 2.2, P.c1 );

						}

						ctx.globalAlpha = 1;

					}

					readings( ctx, [ amps( m * RATINGS.rated, m ), P.c3, turns( sim.phase === 'on' ? MAGNETIC.turns * m * RATINGS.rated : 0 ), P.text ], 12, size );
					readings( ctx, [
						bend( Math.min( 100, sim.rise * 100 ) ), P.c5,
						sim.phase === 'on' ? tipMove( Math.min( sim.rise, 1.05 ) * deflection( BIMETAL.tripRise ) ) : sim.by === 'coil' ? 'tripped by the coil' : 'tripped by the bimetal',
						sim.phase === 'on' || sim.by !== 'coil' ? P.c5 : P.c3
					], f.width - 12, size, 'right' );

				}
			} );
			fig.model = mcb;
			fig.slider( faultEl, 'multiple', {
				label: 'Current through the breaker',
				map, unmap,
				format: ( t ) => `${ Math.round( map( t ) * RATINGS.rated ) } A`,
				color: P.c3
			} );
			fig.sim = sim;
			return fig;

		}
	}
];
