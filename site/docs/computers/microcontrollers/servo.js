// Moving something: a small servo on pin 9, the pulse that tells it where to go, and the loop inside it that gets it there.
import { Group, Path, Shape, Vector3 } from 'naz.js';
import { Figure, electronics, inkedMesh, label, labelSize, lettering, line, palette, parts, shade, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from './shared.js';
import { Graph, areas, narrow, panes, wide } from '../panes.js';

const { block, fuse, loft, rectangle } = electronics, TAU = Math.PI * 2, DEG = Math.PI / 180;

// --- the servo, from the drawings in two of its datasheets, which differ by up to a millimetre or two, so each length here lies between them ---

/** Millimetres: the body, the tabs it is screwed down by, the round top and the output shaft, the shaft standing off one end. */
export const SERVO = { length: 22.5, width: 11.8, body: 22.7, tabs: 32.1, tabLow: 15.8, tabHigh: 18.3, turret: 26.7, horn: 31, shaft: - 5.5 };

/** Pulse widths in microseconds: those the drawing gives for the two ends, and those the Uno's servo library sends. */
export const PULSES = { low: 1000, high: 2000, sendLow: 544, sendHigh: 2400, period: 20000 };

/** The angle in degrees that a pulse asks for, held at the ends of the travel. */
export const target = ( us ) => Math.max( 0, Math.min( 180, ( us - PULSES.low ) / ( PULSES.high - PULSES.low ) * 180 ) );

/** What `Servo.write( degrees )` sends. */
export const pulseFor = ( degrees ) => PULSES.sendLow + ( PULSES.sendHigh - PULSES.sendLow ) * degrees / 180;

/** The servo with its horn on, standing on its base; the horn turns about Z through the shaft. */
export function servoModel() {

	const root = new Group(), horn = new Group(), { length, width, body, tabs, tabLow, tabHigh, turret, horn: top, shaft } = SERVO, ink = ( g, color, width_ = 0.8 ) => inkedMesh( g, { color, cap: 'none', width: width_ } );
	const BLUE = '#3E64C8', CLEAR = '#5C82DE';
	root.add( ink( block( length, width, 0, body, { bevel: 0.3 } ), BLUE ) );
	// the tabs, with a slot open at each end for a screw
	// the flange stands a little proud of the body all round, as on the real case
	const tab = new Shape(), half = tabs / 2, w = width / 2 + 0.25;
	tab.moveTo( - half, - w );
	tab.lineTo( half, - w );
	tab.lineTo( half, - 1.1 );
	tab.absarc( half, 0, 1.1, - Math.PI / 2, Math.PI / 2, true );
	tab.lineTo( half, w );
	tab.lineTo( - half, w );
	tab.lineTo( - half, 1.1 );
	tab.absarc( - half, 0, 1.1, Math.PI / 2, - Math.PI / 2, true );
	tab.closePath();
	for ( const s of [ - 1, 1 ] ) {

		const hole = new Path();
		hole.absarc( s * ( half - 2.6 ), 0, 1, 0, TAU, true );
		tab.holes.push( hole );

	}

	root.add( ink( parts.extrude( tab, tabHigh - tabLow, { curveSegments: 12 } ).translate( 0, 0, ( tabLow + tabHigh ) / 2 ), CLEAR ) );
	// the round top over the output gear, and a smaller one beside it over the gear that drives it
	const ring = ( r, x, z, n = 40 ) => Array.from( { length: n }, ( _, i ) => [ x + r * Math.cos( i / n * TAU ), r * Math.sin( i / n * TAU ), z ] );
	root.add( ink( loft( [ ring( width / 2, shaft, body - 0.01 ), ring( width / 2, shaft, turret - 0.3 ), ring( width / 2 - 0.3, shaft, turret ) ] ), CLEAR ) );
	root.add( ink( loft( [ ring( 3.4, shaft + 6.6, body - 0.01, 28 ), ring( 3.4, shaft + 6.6, turret - 1.6, 28 ), ring( 3.1, shaft + 6.6, turret - 1.3, 28 ) ] ), CLEAR ) );
	root.add( ink( electronics.rod( 2.4, turret - 0.05, top - 1.6, shaft, 0 ), '#F2F2F2' ) );
	// the label on the side, and the three wires that leave the far end
	const marks = [ ...lettering.strokes( 'TOWER PRO', { x: 0, y: 4, size: 1.6, angle: 0 } ), ...lettering.strokes( 'SG90', { x: 0, y: 0.6, size: 1.4 } ) ];
	const panel = inkedMesh( block( 17.2, 8.6, 0, 0.12 ), { color: '#1E1F22', cap: 'none', width: 0.6 } );
	panel.rotation.x = Math.PI / 2;
	panel.position.set( 0, - width / 2 - 0.06, 7.5 );
	const text = inkedMesh( lettering.ribbon( marks, 0.22, { z: 0.15, round: 4 } ), { color: '#D9B65E', cap: 'none', width: 0 } );
	text.rotation.x = Math.PI / 2;
	text.position.set( 0, - width / 2 - 0.06, 5.1 );
	root.add( panel, text );
	const wires = [ '#6B4A3A', '#D8433C', '#F08A2B' ].map( ( color, i ) => ink( fuse( [ parts.revolve( [[ 0, 0 ], [ 0.5, 0 ], [ 0.5, 9 ], [ 0, 9 ]], 10 ).rotateZ( Math.PI / 2 ).translate( length / 2 - 0.2, ( i - 1 ) * 1.05, 2.4 ) ] ), color, 0.5 ) );
	root.add( ...wires );
	// a horn with one arm and five holes, as one of those it comes with
	const arm = new Shape(), reach = 15.5;
	arm.absarc( 0, 0, 3.6, Math.PI / 2, Math.PI * 1.5, false );
	arm.lineTo( reach, - 1.9 );
	arm.absarc( reach, 0, 1.9, - Math.PI / 2, Math.PI / 2, false );
	arm.closePath();
	for ( let i = 0; i < 5; i ++ ) {

		const hole = new Path();
		hole.absarc( reach - i * 2.2, 0, 0.55, 0, TAU, true );
		arm.holes.push( hole );

	}

	horn.add( ink( parts.extrude( arm, 1.6, { curveSegments: 16 } ).translate( 0, 0, top - 0.8 ), '#F5F5F2' ) );
	horn.add( ink( loft( [ rectangle( 7.2, 7.2, top - 3.6, 3.5, 6 ), rectangle( 7.2, 7.2, top - 1.5, 3.5, 6 ) ] ), '#F5F5F2' ) );
	horn.position.set( shaft, 0, 0 );
	root.add( horn );
	return { root, horn };

}

// --- the loop inside -------------------------------------------------------------------------

/** The motor and gears as one turning mass driven by the difference between where the horn is and where it should be. */
class Loop {

	constructor() {

		this.angle = 90;
		this.speed = 0;

	}

	/**
	 * @param {number} goal - Degrees.
	 * @param {number} gain - Share of full drive for each degree of difference.
	 * @param {number} h - Seconds.
	 */
	step( goal, gain, h ) {

		// a difference smaller than the dead band, ten microseconds or about two degrees, does not move the motor
		const error = goal - this.angle, drive = Math.abs( error ) < 1.8 ? 0 : Math.max( - 1, Math.min( 1, gain * error ) );
		// at full drive the horn turns 60 degrees in 0.1 s, as the datasheet gives, and gets up to speed in a few milliseconds
		this.speed += ( drive * 600 - this.speed ) * Math.min( 1, h / 0.012 );
		this.angle = Math.max( - 2, Math.min( 182, this.angle + this.speed * h ) );
		return drive;

	}

}

export const figures = [
	{
		id: 'uno-servo',
		title: 'A servo',
		text: 'A servo is a motor that goes to the angle it is told and holds it there, and this one, a nine-gram SG90, is about the size of a matchbox, with three wires that bring it five volts, ground and a signal from a pin of the Uno, and a white <span class="naz-c1">horn</span> on its shaft to tie things to, which turns as you change the angle in the program.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 1.05, 0.05, 0.62 ] } ), servo = servoModel(), middle = new Vector3( 0, 0, 15 ), loop = new Loop();
			// the horn sweeps half a turn, so the frame is sized for the place where it reaches furthest
			let keep = null;
			for ( let d = 0; d <= 180; d += 15 ) {

				servo.horn.rotation.z = ( d - 90 ) * DEG;
				const k = keeper( servo.root, middle );
				if ( ! keep || k.radius > keep.radius ) keep = k;

			}

			s.root.add( servo.root );
			const named = [[ 'horn', servo.horn, 12, 0, SERVO.horn, shade( P.c1, 0.9 ) ], [ 'output shaft', servo.root, SERVO.shaft, 2.4, SERVO.turret + 1 ], [ 'mounting tab', servo.root, - 14.5, 3, SERVO.tabHigh ], [ 'signal, 5 V and ground', servo.root, SERVO.length / 2 + 6, 0, 2.4 ]], wide_ = columns( named ), phone = columns( named.slice( 0, 3 ) );
			const fig = new Figure( container, {
				aspect: shape( 1.2 ),
				animated: true,
				control: s.control,
				label: 'A small servo with a white horn on its shaft, which turns to the angle set by the slider',
				params: { degrees: 135 },
				update( f, dt ) {

					for ( let t = 0; t < dt; t += 0.002 ) loop.step( f.params.degrees, 0.05, 0.002 );

				},
				draw( f, ctx ) {

					servo.horn.rotation.z = ( loop.angle - 90 ) * DEG;
					s.frame( f, keep( f, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					( narrow() ? phone : wide_ )( f, ctx, s.camera, 1 );
					const size = labelSize( 16 );
					label( ctx, `servo.write( ${ Math.round( f.params.degrees ) } ) sends a pulse of ${ Math.round( pulseFor( f.params.degrees ) ) } µs`, f.width / 2, f.height - size * 0.9, { color: P.text, size: size * 0.92, halo: 2 } );

				}
			} );
			fig.slider( slider, 'degrees', { label: 'The angle in the program', map: ( t ) => Math.round( t * 180 ), unmap: ( v ) => v / 180, format: ( t ) => `${ Math.round( t * 180 ) } degrees`, color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'servo-pulse',
		title: 'Where to go, in a pulse',
		text: 'The pin tells the servo where to go with a pulse every twenty milliseconds, and only <span class="naz-c3">the length of the pulse</span> counts, which this servo\'s drawing gives as one millisecond for one end and two for the other, but because servos differ, the Uno\'s servo library sends anything from 544 to 2,400 microseconds, so asking for the ends of its range drives this one against its stops.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), two = areas(), loop = new Loop();
			const graph = new Graph( { x: [ 0, 60 ], y: [ - 0.3, 1.5 ], across: 'milliseconds', xs: [ 0, 20, 40, 60 ] } );
			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.95 ),
				animated: true,
				label: 'Pulses on the signal wire every twenty milliseconds, whose length sets the angle of a horn drawn from above',
				params: { us: 1500 },
				update( f, dt ) {

					for ( let t = 0; t < dt; t += 0.002 ) loop.step( target( f.params.us ), 0.05, 0.002 );

				},
				draw( f, ctx ) {

					const [ b, a ] = panes( two, f, 0.38, 0.45 ), size = labelSize( 16 ), us = f.params.us, ms = us / 1000, goal = target( us ), stopped = us < PULSES.low || us > PULSES.high;
					graph.frame( ctx, a, 1 );
					ctx.beginPath();
					const y0 = graph.py( 0 ), y1 = graph.py( 1 );
					ctx.moveTo( graph.px( 0 ), y0 );
					for ( let k = 0; k < 3; k ++ ) {

						const x = graph.px( k * 20 ), x2 = graph.px( k * 20 + ms );
						ctx.lineTo( x, y0 );
						ctx.lineTo( x, y1 );
						ctx.lineTo( x2, y1 );
						ctx.lineTo( x2, y0 );

					}

					ctx.lineTo( graph.px( 60 ), y0 );
					ctx.lineJoin = 'miter';
					ctx.lineWidth = 2.6;
					ctx.strokeStyle = P.c3;
					ctx.stroke();
					label( ctx, `${ Math.round( us ) } µs`, graph.px( ms ) + 6, y1 - size * 0.8, { color: P.c3, size, align: 'left', halo: 2 } );
					label( ctx, 'signal wire', graph.box.x, graph.box.y - size * 1.2, { color: P.text, size, align: 'left', halo: 0 } );
					// the servo seen from above, with its travel marked
					const cx = b.x + b.w / 2, cy = b.y + b.h * 0.56, r = Math.min( b.w, b.h ) * 0.34;
					ctx.beginPath();
					ctx.arc( cx, cy, r * 1.08, Math.PI, TAU );
					ctx.strokeStyle = withAlpha( P.ink, 0.2 );
					ctx.lineWidth = 6;
					ctx.stroke();
					for ( const d of [ 0, 45, 90, 135, 180 ] ) {

						const t = Math.PI + d * DEG;
						line( ctx, cx + Math.cos( t ) * r * 0.98, cy + Math.sin( t ) * r * 0.98, cx + Math.cos( t ) * r * 1.18, cy + Math.sin( t ) * r * 1.18, P.muted, 1.4 );
						label( ctx, `${ d }°`, cx + Math.cos( t ) * r * 1.38, cy + Math.sin( t ) * r * 1.38, { color: P.muted, size: size * 0.8, halo: 0, weight: 400 } );

					}

					const now = Math.PI + Math.max( 0, Math.min( 180, loop.angle ) ) * DEG, want = Math.PI + goal * DEG;
					line( ctx, cx, cy, cx + Math.cos( want ) * r * 1.05, cy + Math.sin( want ) * r * 1.05, withAlpha( P.c3, 0.6 ), 1.5, [ 5, 5 ] );
					ctx.lineCap = 'round';
					line( ctx, cx, cy, cx + Math.cos( now ) * r, cy + Math.sin( now ) * r, '#E8E6E0', 13 );
					line( ctx, cx, cy, cx + Math.cos( now ) * r, cy + Math.sin( now ) * r, '#FBFBF8', 10 );
					ctx.fillStyle = shade( P.c1, 0.9 );
					ctx.beginPath();
					ctx.arc( cx, cy, 6, 0, TAU );
					ctx.fill();
					label( ctx, stopped ? 'against its stop' : `${ Math.round( goal ) }°`, cx, cy + size * 1.6, { color: stopped ? P.c5 : P.text, size, halo: 0 } );

				}
			} );
			fig.slider( slider, 'us', { label: 'Length of the pulse', map: ( t ) => PULSES.sendLow + t * ( PULSES.sendHigh - PULSES.sendLow ), unmap: ( v ) => ( v - PULSES.sendLow ) / ( PULSES.sendHigh - PULSES.sendLow ), format: ( t ) => `${ Math.round( PULSES.sendLow + t * ( PULSES.sendHigh - PULSES.sendLow ) ) } microseconds`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'servo-loop',
		title: 'Closing the loop',
		text: 'Inside the servo a <span class="naz-c2">potentiometer</span> on the output shaft gives a voltage for where the horn really is, a small chip compares it with where the pulse says it should be, and the <span class="naz-c1">motor</span> is driven harder the further apart the two are, so that the horn slows as it arrives, and here the angle asked for jumps between 45 and 135 degrees every 0.6 seconds, so that if you drive the motor too hard for each degree of difference the horn, which cannot stop at once, swings past and comes back, while too little leaves it creeping.',
		controls: [ 'slider' ],
		build( container, gainEl ) {

			// the motor and gears get up to speed in about 16 milliseconds, which is assumed, since no datasheet gives it
			const P = palette(), N = 300, angles = new Float32Array( N ), goals = new Float32Array( N ), drives = new Float32Array( N ), LAG = 0.016, H = 0.0005;
			let angle = 45, speed = 0, clock = 0, gathered = 0;
			angles.fill( 45 );
			goals.fill( 45 );
			const fig = new Figure( container, {
				aspect: wide( 1.7, 1 ),
				animated: true,
				label: 'The angle of the horn following an angle asked for that jumps between two values, with the drive of the motor under it',
				params: { gain: 0.05 },
				update( f, dt ) {

					// shown at a quarter of real speed
					for ( let t = 0; t < dt * 0.25; t += H ) {

						clock += H;
						const goal = Math.floor( clock / 0.6 ) % 2 ? 135 : 45, error = goal - angle, drive = Math.abs( error ) < 1.8 ? 0 : Math.max( - 1, Math.min( 1, f.params.gain * error ) );
						speed += ( drive * 600 - speed ) * H / LAG;
						angle += speed * H;
						gathered += H;
						if ( gathered >= 0.005 ) {

							gathered = 0;
							angles.copyWithin( 0, 1 );
							goals.copyWithin( 0, 1 );
							drives.copyWithin( 0, 1 );
							angles[ N - 1 ] = angle;
							goals[ N - 1 ] = goal;
							drives[ N - 1 ] = drive;

						}

					}

				},
				draw( f, ctx ) {

					const size = labelSize( 16 ), small = narrow(), left = small ? 54 : 70, right = f.width - 12, w = right - left, top = size * 2.2, h1 = ( f.height - top - size * 4 ) * 0.64, h2 = ( f.height - top - size * 4 ) * 0.24, y1 = top, y2 = top + h1 + size * 2.2;
					const py = ( d ) => y1 + h1 * ( 1 - d / 180 );
					const trace = ( values, min, max, y, h, color, width_ ) => {

						ctx.beginPath();
						for ( let i = 0; i < N; i ++ ) {

							const x = left + w * i / ( N - 1 ), v = y + h * ( 1 - ( values[ i ] - min ) / ( max - min ) );
							i === 0 ? ctx.moveTo( x, v ) : ctx.lineTo( x, v );

						}

						ctx.lineWidth = width_;
						ctx.strokeStyle = color;
						ctx.stroke();

					};

					for ( const d of [ 0, 45, 90, 135, 180 ] ) {

						line( ctx, left, py( d ), right, py( d ), withAlpha( P.ink, d % 90 ? 0.04 : 0.08 ), 1 );
						label( ctx, `${ d }°`, left - 8, py( d ), { color: P.muted, size: size * 0.8, align: 'right', halo: 0, weight: 400 } );

					}

					ctx.lineJoin = 'round';
					trace( goals, 0, 180, y1, h1, withAlpha( P.c3, 0.75 ), 1.8 );
					trace( angles, 0, 180, y1, h1, P.c2, 2.8 );
					line( ctx, left, y2 + h2 / 2, right, y2 + h2 / 2, withAlpha( P.ink, 0.2 ), 1 );
					trace( drives, - 1, 1, y2, h2, P.c1, 2 );
					let peak = 0;
					for ( let i = 1; i < N; i ++ ) if ( goals[ i ] === goals[ N - 1 ] ) peak = Math.max( peak, ( angles[ i ] - goals[ i ] ) * Math.sign( goals[ i ] - 90 ) );
					label( ctx, 'asked for', right, y1 - size * 0.7, { color: P.c3, size: size * 0.86, align: 'right', halo: 0 } );
					label( ctx, 'where the horn is', left, y1 - size * 0.7, { color: shade( P.c2, 0.8 ), size: size * 0.86, align: 'left', halo: 0 } );
					label( ctx, 'motor drive', left, y2 - size * 0.6, { color: P.c1, size: size * 0.86, align: 'left', halo: 0 } );
					label( ctx, peak > 2 ? `swings ${ Math.round( peak ) } degrees past` : 'settles without swinging past', f.width / 2 + 20, f.height - size * 0.8, { color: peak > 2 ? P.c5 : P.muted, size: size * 0.86, halo: 0 } );

				}
			} );
			fig.slider( gainEl, 'gain', { label: 'Drive for each degree of difference', map: ( t ) => 0.005 + t * t * 0.4, unmap: ( v ) => Math.sqrt( ( v - 0.005 ) / 0.4 ), format: ( t ) => `${ ( ( 0.005 + t * t * 0.4 ) * 100 ).toFixed( 1 ) } percent of full drive a degree`, color: P.c1 } );
			return fig;

		}
	}
];
