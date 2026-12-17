// Speed, torque and efficiency: the voltage a turning motor makes, how that voltage holds the current down once it is
// running, the four curves its maker publishes, drawn live from the same two equations, and what a different winding does.
import { Euler, Quaternion, Vector3 } from 'naz.js';
import { Figure, Projection, circle, circuit, faded, label, labelSize, line, palette, reading, tone, turnArrow3, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { FA130, INERTIA, MOTOR, MotorModel, STATIONS, WINDINGS, commutate, steady } from './model.js';
import { axes, band, chart, crossSection, readings, trace } from './commutator.js';

const TAU = Math.PI * 2, RPM = 30 / Math.PI;
const SOLID = [], DASH = [ 5, 4 ];

/** How many times slower than the real motor the armature is drawn turning, so that the eye can follow it. */
const SLOW = 700;

/** A whole number with its thousands set apart, remade only when it changes. */
function grouped( suffix = '' ) {

	let shown = NaN, text = '';
	return ( n ) => {

		const r = Math.round( n );
		if ( r !== shown ) {

			shown = r;
			text = r.toLocaleString( 'en-US' ) + suffix;

		}

		return text;

	};

}

/** Where the hole in each terminal tab is, (+) first, in the motor's coordinates: out along the tab at its drawn tilt. */
function tabHoles() {

	const t = FA130.terminals, tilt = t.tilt * Math.PI / 180, along = t.length - 1.2, foot = FA130.flats / 2 + 0.15;
	return [ 1, - 1 ].map( ( side ) => new Vector3( STATIONS.terminal, foot + along * Math.sin( tilt ), side * ( t.apart / 2 + 0.1 + along * Math.cos( tilt ) ) ) );

}

/**
 * A voltmeter: a dark case with a window that shows the reading and two sockets, red for (+) and black for (−), at its foot.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left of the case, px.
 * @param {number} y - Top.
 * @param {number} w
 * @param {string} text - The reading.
 * @param {Object} jacks - Receives `plus` and `minus`, each `{x, y}`, where the leads go in.
 */
function voltmeter( ctx, x, y, w, text, jacks ) {

	const P = palette(), h = w * 1.25, size = Math.round( w * 0.19 );
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, w * 0.1 );
	ctx.fillStyle = '#3B4047';
	ctx.fill();
	ctx.beginPath();
	ctx.roundRect( x + w * 0.1, y + w * 0.12, w * 0.8, w * 0.42, w * 0.04 );
	ctx.fillStyle = '#C9D3C2';
	ctx.fill();
	label( ctx, text, x + w * 0.5, y + w * 0.34, { color: '#1E2420', size, halo: 0 } );
	label( ctx, 'volts', x + w * 0.5, y + w * 0.72, { color: '#D9DBDD', size: Math.round( size * 0.75 ), halo: 0 } );
	jacks.plus.x = x + w * 0.27;
	jacks.minus.x = x + w * 0.73;
	jacks.plus.y = jacks.minus.y = y + h - w * 0.2;
	circle( ctx, jacks.plus.x, jacks.plus.y, w * 0.08, P.c5, '#1A1C1F', 1.5 );
	circle( ctx, jacks.minus.x, jacks.minus.y, w * 0.08, '#202326', '#8A8F96', 1.5 );

}

/** A test lead from a socket to a point, sagging between them. */
function lead( ctx, from, x, y, color ) {

	ctx.beginPath();
	ctx.moveTo( from.x, from.y );
	ctx.bezierCurveTo( from.x, from.y + 40, x, y + 50, x, y );
	ctx.lineCap = 'round';
	ctx.strokeStyle = color;
	ctx.lineWidth = 3;
	ctx.stroke();
	circle( ctx, x, y, 4, color );

}

/**
 * The circuit of a running motor: the two cells, a switch, and the motor as its resistance in series with the voltage that
 * its turning makes, with the charge moving round at a pace that follows the current.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b - Where the loop runs, px.
 * @param {boolean} on - Whether the switch is closed.
 * @param {number} phase - How far the charge has moved, px.
 * @param {Float32Array} path - Ten numbers, filled here.
 * @param {Array<string>} texts - The supply, the resistance and the back voltage, as text.
 * @param {number} size - Of the text, px.
 */
function loop( ctx, b, on, phase, path, texts, size ) {

	const P = palette(), x0 = b.x, x1 = b.x + b.w, y0 = b.y, y1 = b.y + b.h, ym = ( y0 + y1 ) / 2, ink = P.ink;
	path[ 0 ] = x0; path[ 1 ] = ym - 14; path[ 2 ] = x0; path[ 3 ] = y0; path[ 4 ] = x1; path[ 5 ] = y0; path[ 6 ] = x1; path[ 7 ] = y1; path[ 8 ] = x0; path[ 9 ] = y1;
	circuit.wire( ctx, path, ink, 2.2 );
	line( ctx, x0, y1, x0, ym + 14, ink, 2.2 );
	if ( on ) circuit.charge( ctx, path, phase, P.c0, { gap: 18, radius: 2.8 } );
	// two cells, long plate (+) above the short one
	for ( const dy of [ - 9, 9 ] ) {

		line( ctx, x0 - 15, ym + dy - 4, x0 + 15, ym + dy - 4, ink, 2.2 );
		line( ctx, x0 - 8, ym + dy + 4, x0 + 8, ym + dy + 4, ink, 4 );

	}

	line( ctx, x0, ym - 13, x0, ym - 14, ink, 2.2 );
	write( ctx, texts[ 0 ], x0 - 20, ym, P.c3, size, 'right' );
	// the switch, on the top wire
	const sx = x0 + b.w * 0.3;
	ctx.fillStyle = P.paper;
	ctx.fillRect( sx - 15, y0 - 3, 32, 6 );
	circle( ctx, sx - 13, y0, 3, P.paper, ink, 1.8 );
	circle( ctx, sx + 13, y0, 3, P.paper, ink, 1.8 );
	line( ctx, sx - 11, y0 - 1, sx + 12, on ? y0 - 2 : y0 - 16, ink, 2.2 );
	// the motor: its resistance and its back voltage, in a dashed frame
	const r0 = y0 + b.h * 0.14, r1 = y0 + b.h * 0.46, e = y0 + b.h * 0.68, er = Math.min( 15, b.h * 0.11 );
	ctx.fillStyle = P.paper;
	ctx.fillRect( x1 - 3, r0, 6, r1 - r0 );
	circuit.resistor( ctx, x1, r0, x1, r1, 7 );
	ctx.fillRect( x1 - 3, e - er, 6, 2 * er );
	circle( ctx, x1, e, er, P.paper, P.c2, 2.2 );
	write( ctx, '+', x1, e - er * 0.45, P.c2, Math.round( size * 0.9 ) );
	write( ctx, '−', x1, e + er * 0.5, P.c2, Math.round( size * 0.9 ) );
	ctx.setLineDash( DASH );
	ctx.strokeStyle = faded( ink, 0.35 );
	ctx.lineWidth = 1;
	ctx.strokeRect( x1 - 22, r0 - 8, 44, e + er + 8 - r0 + 8 );
	ctx.setLineDash( SOLID );
	write( ctx, texts[ 1 ], x1 + 26, ( r0 + r1 ) / 2, P.text, size, 'left' );
	write( ctx, texts[ 2 ], x1 + 26, e, P.c2, size, 'left' );
	write( ctx, 'motor', x1, e + er + 8 + size * 0.95, P.muted, Math.round( size * 0.85 ) );

}

/**
 * The motor's constants blended between two of the published windings, for a slider that runs across all three: each
 * constant is taken a fixed fraction of the way between its two neighbours on a scale of ratios, so that the published
 * windings are met exactly.
 *
 * @param {number} w - 0 for 70 turns of 0.22 mm, 1 for 100 of 0.18 mm, 2 for 150 of 0.14 mm.
 * @param {Object} out - Receives the fields `steady` needs, and `turns` and `wire`.
 * @return {Object} out
 */
function blend( w, out ) {

	const i = Math.min( 1, Math.floor( w ) ), f = w - i, a = WINDINGS[ i ], b = WINDINGS[ i + 1 ], g = ( p, q ) => p * Math.pow( q / p, f );
	out.turns = g( a.turns, b.turns );
	out.wire = g( a.wire, b.wire );
	out.resistance = g( a.resistance, b.resistance );
	out.ke = g( a.ke, b.ke );
	out.kt = g( a.kt, b.kt );
	out.noLoad.amps = g( a.noLoad.amps, b.noLoad.amps );
	return out;

}

/**
 * Places the turns of one side of a coil in its slot, as the centres of round wires stacked in rows along the tooth,
 * starting against the tooth and working outwards, each row as long as the shoe above it allows.
 *
 * @param {number} count
 * @param {number} diameter - Of the wire over its enamel, mm.
 * @param {Float32Array} out - Receives [ across, along ] pairs.
 * @return {number} How many were placed.
 */
function packTurns( count, diameter, out ) {

	const r = diameter / 2, U = FA130.core.tooth / 2 + 0.1, s0 = 2.4, shoe = 4.95, step = Math.sqrt( 3 ) * r;
	let n = 0;
	for ( let col = 0; n < count && col < 40; col ++ ) {

		const u = U + r + col * step, top = Math.sqrt( Math.max( 0, shoe * shoe - ( u + r ) * ( u + r ) ) ) - r;
		for ( let s = s0 + r + ( col % 2 ) * r; s <= top && n < count; s += 2 * r ) {

			out[ 2 * n ] = u;
			out[ 2 * n + 1 ] = s;
			n ++;

		}

		if ( top < s0 + 2 * r ) break;

	}

	return n;

}

/** The words under the four charts. */
const LEGEND = [ 'power to the shaft', 'loss that grows with load', 'heat in the wire', '○ the maker’s figures' ];

/** The order of the four charts. */
const KEYS = [ 'speed', 'current', 'power', 'efficiency' ];

/** No current in any coil. */
const ZERO = [ 0, 0, 0 ];

/** How much thicker a wire is over its enamel than its copper, assumed: the maker does not say which grade of enamel it uses. */
const ENAMEL = 1.1;

export const figures = [
	{
		id: 'curve-emf',
		title: 'Turned by hand',
		text: 'Disconnect the cells, turn the shaft by hand and the motor makes a voltage of its own across its terminals, because its coils are now moving through the magnets’ field, and the <span class="naz-c2">voltage</span> grows in step with the speed, 2.16 millivolts for every radian a second, so that at the 12,300 revolutions a minute it reaches on two cells it makes 2.79 volts, nearly all of the 3 volts that drive it.',
		controls: [ 'slider' ],
		build( container, speedEl ) {

			const P = palette(), s = stage( { euler: [ 0.5, 0.72, 0 ] } ), motor = new MotorModel();
			s.root.add( motor.root );
			const middle = motor.centre.clone(), keep = keeper( motor.root, middle ), holes = tabHoles(), view = new Projection();
			const pane = { left: 0, top: 0, width: 1, height: 1 }, jacks = { plus: { x: 0, y: 0 }, minus: { x: 0, y: 0 } }, at = [ { x: 0, y: 0 }, { x: 0, y: 0 } ];
			const shaftAt = new Vector3( FA130.front - 1.5, 0, 0 ), u = new Vector3( 0, 1, 0 ), v = new Vector3( 0, 0, 1 ), teal = tone( P.c2 );
			const a = axes( { x0: 0, x1: 14000, y0: 0, y1: 3.2, xs: [ 0, 4000, 8000, 12000 ], ys: [ 0, 1, 2, 3 ], xText: ( x ) => x.toLocaleString( 'en-US' ), xName: 'speed, r/min', yName: 'voltage across the terminals, V' } );
			const volts = reading( '{0} V', 2 ), rpm = grouped( ' r/min' ), noLoad = ( MOTOR.volts - MOTOR.noLoad.amps * MOTOR.resistance );
			const emf = ( n ) => MOTOR.ke * n / RPM;
			let angle = 0, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.75,
				animated: true,
				control: s.control,
				label: 'The motor with a voltmeter on its terminals, turned by hand, and the voltage it makes plotted against its speed',
				params: { rpm: 8000 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					angle = ( angle + f.params.rpm / RPM / SLOW * dt ) % TAU;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), n = f.params.rpm, E = emf( n );
					motor.pose( angle );
					pane.width = wide ? W * 0.5 : W;
					pane.height = wide ? H : H * 0.55;
					s.frame( pane, keep( pane ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					view.set( pane, motor.root, s.camera );
					turnArrow3( ctx, view, shaftAt, u, v, 3.2, angle, 2.4 * Math.min( 1, n / 12300 ), teal, 0.8 );
					// the voltmeter, its leads clipped to the holes in the tabs
					const mw = Math.min( pane.width * 0.2, pane.height * 0.24 ), mx = pane.width - mw - 8, my = pane.height - mw * 1.25 - 8;
					for ( let k = 0; k < 2; k ++ ) {

						at[ k ].x = view.x( holes[ k ].x, holes[ k ].y, holes[ k ].z );
						at[ k ].y = view.y( holes[ k ].x, holes[ k ].y, holes[ k ].z );

					}

					voltmeter( ctx, mx, my, mw, volts( E ), jacks );
					lead( ctx, jacks.minus, at[ 1 ].x, at[ 1 ].y, '#2A2E33' );
					lead( ctx, jacks.plus, at[ 0 ].x, at[ 0 ].y, P.c5 );
					readings( ctx, 12, size * 1.1, [ rpm( n ), P.text, 'turned by hand, cells off', P.muted ], size );
					// the voltage against the speed: one straight line
					const b = a.box;
					b.x = wide ? W * 0.58 : W * 0.13;
					b.y = wide ? H * 0.12 : H * 0.62;
					b.w = wide ? W * 0.38 : W * 0.8;
					b.h = wide ? H * 0.72 : H - b.y - size * 3;
					chart( ctx, a, size, P.c2 );
					trace( ctx, a, emf, P.c2, 2.6, SOLID, 2 );
					const nx = a.X( MOTOR.noLoad.rpm ), ny = a.Y( noLoad );
					line( ctx, nx, ny, nx, a.Y( 0 ), faded( P.ink, 0.3 ), 1, DASH );
					circle( ctx, nx, ny, 4.5, P.paper, P.ink, 1.5 );
					write( ctx, 'running free on 3 V', nx - 8, ny - size * 0.9, P.muted, Math.round( size * 0.85 ), 'right' );
					circle( ctx, a.X( n ), a.Y( E ), 5.5, P.c2, P.paper, 2 );

				}
			} );
			fig.slider( speedEl, 'rpm', { label: 'How fast the shaft is turned', map: ( t ) => t * 14000, unmap: ( x ) => x / 14000, format: ( t ) => `${ Math.round( t * 14000 ) } revolutions a minute`, color: P.c2 } );
			return fig;

		}
	},
	{
		id: 'curve-start',
		title: 'Switched on',
		text: 'Close the switch and at first only the motor’s 1.43 ohms hold the <span class="naz-c5">current</span> back, so 2.1 amps rush in and the torque is large, but as the armature gathers <span class="naz-c2">speed</span> its own back voltage rises against the cells and the current falls away, within a tenth of a second, to the little that friction needs, while a brake on the shaft slows it and lets more current through, and the spin-up shown, slowed forty times, rests on an armature whose weight is assumed.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, switchEl ) {

			const P = palette(), s = stage(), motor = new MotorModel(), view0 = new Quaternion().setFromEuler( new Euler( - 1.05, 0.5, 0.1 ) );
			s.control.quaternion.copy( view0 );
			s.root.add( motor.root );
			const radius = motor.extent, middle = motor.centre, flow = commutate( 0, 0 ), pane = { left: 0, top: 0, width: 1, height: 1 }, lb = { x: 0, y: 0, w: 1, h: 1 };
			motor.cut( 'along' );
			const MOTION = 40, HISTORY = 300, speedTrace = new Float32Array( HISTORY ), currentTrace = new Float32Array( HISTORY ), path = new Float32Array( 10 );
			const state = { speed: 0, current: 0, time: 0, shown: 0, phase: 0, head: 0, count: 0, since: 0 };
			const speedAxes = axes( { x0: - 300, x1: 0, y0: 0, y1: 14000, xs: [ - 300, - 200, - 100, 0 ], ys: [ 0, 4000, 8000, 12000 ], xText: ( x ) => String( - x ), yText: ( y ) => y.toLocaleString( 'en-US' ), xName: 'milliseconds ago', yName: 'speed, r/min' } );
			const currentAxes = axes( { x0: - 300, x1: 0, y0: 0, y1: 2.4, xs: [ - 300, - 200, - 100, 0 ], ys: [ 0, 1, 2 ], xText: ( x ) => String( - x ), xName: 'milliseconds ago', yName: 'current, A' } );
			const past = ( values ) => ( x ) => {

				const k = Math.round( - x ), i = ( state.head - 1 - k + HISTORY * 2 ) % HISTORY;
				return values[ i ];

			};

			const speedAt = past( speedTrace ), currentAt = past( currentTrace );
			const texts = [ '3.00 V', `R ${ MOTOR.resistance.toFixed( 2 ) } Ω`, '' ], emfText = reading( 'E {0} V', 2 ), amps = reading( '{0} A', 2 ), load = reading( 'brake {0} mN m', 2 ), rpm = grouped( ' r/min' );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.5 : 1.3,
				animated: true,
				control: s.control,
				fixedStep: 1 / 600,
				label: 'The motor cut open and its circuit, switched on and off with a brake on its shaft, with its speed and current plotted over the last three tenths of a second',
				params: { load: 0.3e-3, on: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const dt = h / MOTION, w = MOTOR, on = f.params.on === 0;
					let torque;
					if ( on ) {

						state.current = ( w.volts - w.ke * state.speed ) / w.resistance;
						torque = w.kt * ( state.current - w.noLoad.amps ) - f.params.load;

					} else {

						state.current = 0;
						torque = - w.friction - f.params.load;

					}

					if ( state.speed <= 0 && torque <= 0 ) {

						state.speed = 0; // the brake and the friction hold it still
						if ( on ) state.current = w.volts / w.resistance;

					} else state.speed = Math.max( 0, state.speed + torque / INERTIA * dt );

					state.since += dt;
					if ( state.since >= 1e-3 ) {

						state.since -= 1e-3;
						speedTrace[ state.head ] = state.speed * RPM;
						currentTrace[ state.head ] = state.current;
						state.head = ( state.head + 1 ) % HISTORY;
						state.count = Math.min( HISTORY, state.count + 1 );

					}

				},
				update( f, dt ) {

					state.shown = ( state.shown + state.speed / SLOW * dt ) % TAU;
					state.phase += dt * state.current * 60;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), E = MOTOR.ke * state.speed, on = f.params.on === 0;
					commutate( state.shown, state.current, flow );
					motor.pose( state.shown ).paint( flow.coils, { scale: 1.4, brush: state.current } );
					pane.width = wide ? W * 0.5 : W;
					pane.height = wide ? H * 0.56 : H * 0.34;
					s.frame( pane, radius * 1.03 / Math.min( 1, pane.width / pane.height ), middle );
					motor.update();
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					// the circuit
					texts[ 2 ] = emfText( E );
					lb.x = wide ? W * 0.58 : W * 0.2;
					lb.y = wide ? H * 0.1 : H * 0.39;
					lb.w = wide ? W * 0.24 : W * 0.48;
					lb.h = wide ? H * 0.38 : H * 0.19;
					loop( ctx, lb, on, state.phase, path, texts, size );
					readings( ctx, lb.x + lb.w * 0.47, lb.y + lb.h * 0.5 - size * 1.35, [ rpm( state.speed * RPM ), P.c2, amps( state.current ), P.c5, load( f.params.load * 1000 ), P.c1 ], Math.round( size * 0.9 ), 'center' );
					// the speed and the current over the last three tenths of a second
					const n = Math.max( 1, state.count - 1 );
					for ( let k = 0; k < 2; k ++ ) {

						const b = k === 0 ? speedAxes : currentAxes, box = b.box, color = k === 0 ? P.c2 : P.c5;
						box.x = W * ( wide ? 0.08 + 0.5 * k : 0.15 );
						box.y = wide ? H * 0.68 : H * ( 0.64 + 0.19 * k );
						box.w = W * ( wide ? 0.38 : 0.78 );
						box.h = wide ? H * 0.22 : H * 0.11;
						chart( ctx, b, size, color );
						trace( ctx, b, k === 0 ? speedAt : currentAt, color, 2.4, SOLID, n, - n, 0 );

					}

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Brake on the shaft', map: ( t ) => t * 4e-3, unmap: ( x ) => x / 4e-3, format: ( t ) => `${ ( t * 4 ).toFixed( 2 ) } millinewton metres`, color: P.c1 } );
			fig.segmented( switchEl, 'on', [ 'Switched on', 'Switched off' ], { label: 'The switch' } );
			return fig;

		}
	},
	{
		id: 'curve-four',
		title: 'The four curves',
		text: 'Load the shaft with the brake and the four curves the maker publishes come straight out of the two equations, the <span class="naz-c2">speed</span> falling in a straight line as the torque rises, the <span class="naz-c5">current</span> climbing in another, the power out rising to its top at half the stall torque and the efficiency peaking near 45 percent while the motor is still running fast, with the maker’s own figures drawn as rings that the lines pass through, and the shading shows where the input goes, to <span class="naz-c2">the shaft</span>, to <span class="naz-c1">a loss that grows with the load</span> and to <span class="naz-c5">heat in the wire</span>, which together with friction is why the efficiency stays some 9 points below what a perfect motor would reach.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, windEl ) {

			const P = palette(), sets = [ MOTOR, WINDINGS[ 0 ] ], torque = ( x ) => x / 1000, size0 = labelSize( 15 );
			// the maker's efficiency curves, read off the drawing, peak at these points: torque, mN m, and percent
			const traced = [[ 0.77, 44.2 ], [ 0.60, 43.0 ]];
			const charts = sets.map( ( w ) => {

				const x1 = w.stall.torque * 1000 * 1.03, xs = w === MOTOR ? [ 0, 1, 2, 3 ] : [ 0, 1, 2 ], big = w === MOTOR;
				return {
					speed: axes( { x0: 0, x1, y0: 0, y1: big ? 14000 : 10000, xs, ys: big ? [ 0, 4000, 8000, 12000 ] : [ 0, 3000, 6000, 9000 ], yText: ( y ) => y.toLocaleString( 'en-US' ), xName: 'torque, mN m', yName: 'speed, r/min' } ),
					current: axes( { x0: 0, x1, y0: 0, y1: 2.4, xs, ys: [ 0, 1, 2 ], xName: 'torque, mN m', yName: 'current, A' } ),
					power: axes( { x0: 0, x1, y0: 0, y1: big ? 7 : 3.5, xs, ys: big ? [ 0, 2, 4, 6 ] : [ 0, 1, 2, 3 ], xName: 'torque, mN m', yName: 'power, W' } ),
					efficiency: axes( { x0: 0, x1, y0: 0, y1: 60, xs, ys: [ 0, 20, 40, 60 ], xName: 'torque, mN m', yName: 'efficiency, %' } )
				};

			} );
			let w = MOTOR, V = MOTOR.volts;
			const amps = ( x ) => w.noLoad.amps + torque( x ) / w.kt, omega = ( x ) => Math.max( 0, ( V - amps( x ) * w.resistance ) / w.ke );
			const speed = ( x ) => omega( x ) * RPM, output = ( x ) => torque( x ) * omega( x ), shaft = ( x ) => w.ke * amps( x ) * omega( x ), input = ( x ) => V * amps( x ), zero = () => 0;
			const efficiency = ( x ) => 100 * output( x ) / input( x );
			const ideal = ( x ) => {

				// if all the torque the coils make, less what friction takes with no load, reached the shaft
				const i = w.noLoad.amps + torque( x ) / w.ke, o = Math.max( 0, ( V - i * w.resistance ) / w.ke );
				return 100 * torque( x ) * o / ( V * i );

			};

			const run = {}, texts = { speed: grouped( ' r/min' ), current: reading( '{0} A', 2 ), power: reading( '{0} W out', 2 ), efficiency: reading( '{0} %', 1 ), load: reading( 'brake {0} mN m', 2 ) };
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.45,
				label: 'The motor’s speed, current, power and efficiency plotted against the torque on its shaft, with the maker’s published points',
				params: { load: 0.4, wind: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 12 ), c = charts[ f.params.wind ], small = Math.round( size * 0.85 );
					w = sets[ f.params.wind ];
					V = w.volts;
					const x = f.params.load * w.stall.torque * 1000;
					steady( V, torque( x ), w, run );
					write( ctx, `${ w.name } on ${ V.toFixed( 1 ) } V`, 12, size * 1.1, P.text, size, 'left' );
					write( ctx, texts.load( x ), W - 12, size * 1.1, P.c1, size, 'right' );
					const gx = wide ? 0.08 : 0.15, gw = wide ? 0.4 : 0.33, top = size * 4, rowH = ( H - top - size * 2.6 ) / 2;
					let k = 0;
					for ( let q = 0; q < 4; q ++ ) {

						const key = KEYS[ q ], a = c[ key ], b = a.box, col = k % 2, row = Math.floor( k / 2 );
						b.x = W * ( gx + col * ( wide ? 0.5 : 0.52 ) );
						b.w = W * gw;
						b.y = top + row * rowH;
						b.h = rowH - size * 4.2;
						k ++;
						chart( ctx, a, size, key === 'speed' ? P.c2 : key === 'current' ? P.c5 : P.text );
						const X = a.X( x );
						if ( key === 'speed' ) {

							trace( ctx, a, speed, P.c2, 2.4, SOLID, 2 );
							rings( ctx, a, [ 0, w.noLoad.rpm, w.maxEfficiency.torque * 1000, w.maxEfficiency.rpm, w.stall.torque * 1000, 0 ] );
							circle( ctx, X, a.Y( run.rpm ), 5, P.c2, P.paper, 2 );
							write( ctx, texts.speed( run.rpm ), b.x + b.w, b.y - size * 0.8, P.c2, small, 'right' );

						} else if ( key === 'current' ) {

							trace( ctx, a, amps, P.c5, 2.4, SOLID, 2 );
							rings( ctx, a, [ 0, w.noLoad.amps, w.maxEfficiency.torque * 1000, w.maxEfficiency.amps, w.stall.torque * 1000, w.stall.amps ] );
							circle( ctx, X, a.Y( run.current ), 5, P.c5, P.paper, 2 );
							write( ctx, texts.current( run.current ), b.x + b.w, b.y - size * 0.8, P.c5, small, 'right' );

						} else if ( key === 'power' ) {

							band( ctx, a, zero, output, faded( P.c2, 0.55 ) );
							band( ctx, a, output, shaft, faded( P.c1, 0.5 ) );
							band( ctx, a, shaft, input, faded( P.c5, 0.3 ) );
							trace( ctx, a, input, faded( P.ink, 0.6 ), 1.4 );
							trace( ctx, a, output, P.c2, 2.4 );
							rings( ctx, a, [ w.maxEfficiency.torque * 1000, w.maxEfficiency.watts ] );
							circle( ctx, X, a.Y( run.output ), 5, P.c2, P.paper, 2 );
							write( ctx, texts.power( run.output ), b.x + b.w, b.y - size * 0.8, P.c2, small, 'right' );

						} else {

							band( ctx, a, efficiency, ideal, faded( P.c1, 0.35 ), 160 );
							trace( ctx, a, ideal, faded( P.ink, 0.45 ), 1.4, DASH, 160 );
							trace( ctx, a, efficiency, P.text, 2.4, SOLID, 160 );
							const best = w.maxEfficiency, published = 100 * best.torque * best.rpm / RPM / ( V * best.amps );
							rings( ctx, a, [ best.torque * 1000, published ] );
							const t = traced[ f.params.wind ];
							circle( ctx, a.X( t[ 0 ] ), a.Y( t[ 1 ] ), 3, faded( P.ink, 0.55 ) );
							circle( ctx, X, a.Y( run.efficiency * 100 ), 5, P.text, P.paper, 2 );
							write( ctx, texts.efficiency( run.efficiency * 100 ), b.x + b.w, b.y - size * 0.8, P.text, small, 'right' );
							write( ctx, 'perfect motor', a.X( a.x1 * 0.62 ), a.Y( ideal( a.x1 * 0.62 ) ) - size * 0.8, P.muted, small );

						}

						line( ctx, X, b.y, X, b.y + b.h, faded( P.ink, 0.35 ), 1 );

					}

					const ly = H - size0 * ( wide ? 0.9 : 2.2 );
					for ( let i = 0; i < 4; i ++ ) write( ctx, LEGEND[ i ], W * ( wide ? 0.14 + 0.24 * i : 0.27 + 0.48 * ( i % 2 ) ), ly + ( wide ? 0 : size0 * 1.3 * Math.floor( i / 2 ) ), i === 0 ? P.c2 : i === 1 ? P.c1 : i === 2 ? P.c5 : P.muted, small );

				}
			} );
			/**
			 * The maker's published points on a chart, as rings.
			 *
			 * @param {CanvasRenderingContext2D} ctx
			 * @param {Object} a
			 * @param {Array<number>} pts - x, y pairs.
			 */
			function rings( ctx, a, pts ) {

				for ( let i = 0; i < pts.length; i += 2 ) circle( ctx, a.X( pts[ i ] ), a.Y( pts[ i + 1 ] ), 5.5, null, palette().ink, 1.8 );

			}

			fig.slider( loadEl, 'load', { label: 'Brake on the shaft', format: ( t ) => `${ Math.round( t * 100 ) } percent of the stall torque`, color: P.c1 } );
			fig.segmented( windEl, 'wind', [ '3 volt winding', '1.5 volt winding' ], { label: 'Which winding' } );
			return fig;

		}
	},
	{
		id: 'curve-winding',
		title: 'What the winding does',
		text: 'The maker winds the same iron three ways, 70 turns of 0.22 millimetre wire, 100 of 0.18 or 150 of 0.14, and more turns of thinner wire make a motor that turns <span class="naz-c2">more slowly</span> for each volt, since every turn adds to the voltage it makes, and draws <span class="naz-c5">less current</span>, since the wire is longer and thinner, which is why the 70-turn motor is meant for one cell and the 150-turn one is given the most voltage, and between the three the model blends their measured constants, while the size of the enamel on the wire drawn in the slots is assumed.',
		controls: [ 'slider', 'slider' ],
		build( container, windEl, voltsEl ) {

			const P = palette(), mix = { noLoad: { amps: 0 } }, centres = new Float32Array( 400 ), shown = { turns: - 1, wire: - 1, count: 0 };
			const speedAxes = axes( { x0: 0, x1: 6, y0: 0, y1: 20000, xs: [ 0, 2, 4, 6 ], ys: [ 0, 5000, 10000, 15000, 20000 ], yText: ( y ) => y.toLocaleString( 'en-US' ), xName: 'torque, mN m', yName: 'speed, r/min' } );
			const currentAxes = axes( { x0: 0, x1: 6, y0: 0, y1: 4.5, xs: [ 0, 2, 4, 6 ], ys: [ 0, 1, 2, 3, 4 ], xName: 'torque, mN m', yName: 'current, A' } );
			let w = mix, V = 3;
			const stallOf = () => w.kt * ( V / w.resistance - w.noLoad.amps ) * 1000;
			const speed = ( x ) => Math.max( 0, ( V - ( w.noLoad.amps + x / 1000 / w.kt ) * w.resistance ) / w.ke ) * RPM;
			const amps = ( x ) => Math.min( V / w.resistance, w.noLoad.amps + x / 1000 / w.kt );
			const turnsText = reading( '{0} turns of {1} mm wire', 0, 2 ), ohms = reading( 'coils {0} Ω between the brushes', 2 ), perVolt = grouped( ' r/min per volt' ), free = grouped( ' r/min with no load' ), stallText = reading( 'stall {0} A, {1} mN m', 2, 2 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.6 : 1.6,
				label: 'The armature cut across with the turns of its coils drawn in the slots, and the speed and current lines of the motor as its winding and supply voltage change',
				params: { wind: 1, volts: 3 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 );
					blend( f.params.wind, mix );
					V = f.params.volts;
					// the turns in the slots, placed again only when the winding changes
					const turns = Math.round( mix.turns ), wire = Math.round( mix.wire * 200 ) / 200;
					if ( turns !== shown.turns || wire !== shown.wire ) {

						shown.turns = turns;
						shown.wire = wire;
						shown.count = packTurns( turns, wire * ENAMEL, centres );

					}

					const cx = wide ? W * 0.2 : W / 2, cy = wide ? H * 0.5 : H * 0.24, px = ( wide ? Math.min( W * 0.17, H * 0.4 ) : Math.min( W * 0.42, H * 0.2 ) ) / ( FA130.diameter / 2 ), angle = 0;
					crossSection( ctx, cx, cy, px, angle, ZERO, 1, false );
					const r = Math.max( 0.6, wire * ENAMEL / 2 * px ), copper = Math.max( 0.4, wire / 2 * px );
					for ( let k = 0; k < 3; k ++ ) {

						const theta = angle + k * TAU / 3, c = Math.cos( theta ), n = Math.sin( theta );
						for ( let side = - 1; side <= 1; side += 2 ) {

							ctx.beginPath();
							for ( let i = 0; i < shown.count; i ++ ) {

								const across = side * centres[ 2 * i ], along = centres[ 2 * i + 1 ], X = cx + ( along * n + across * c ) * px, Y = cy - ( along * c - across * n ) * px;
								ctx.moveTo( X + r, Y );
								ctx.arc( X, Y, r, 0, TAU );

							}

							ctx.fillStyle = '#6F4A2C';
							ctx.fill();
							ctx.beginPath();
							for ( let i = 0; i < shown.count; i ++ ) {

								const across = side * centres[ 2 * i ], along = centres[ 2 * i + 1 ], X = cx + ( along * n + across * c ) * px, Y = cy - ( along * c - across * n ) * px;
								ctx.moveTo( X + copper, Y );
								ctx.arc( X, Y, copper, 0, TAU );

							}

							ctx.fillStyle = '#D08A54';
							ctx.fill();

						}

					}

					const ty = cy + 10.05 * px + size * 1.3;
					readings( ctx, cx, ty, [ turnsText( turns, wire ), P.text, ohms( mix.resistance ), P.muted ], size, 'center' );
					// the speed and current lines of the three published windings, faint, and of this one
					for ( let k = 0; k < 2; k ++ ) {

						const a = k === 0 ? speedAxes : currentAxes, b = a.box, color = k === 0 ? P.c2 : P.c5;
						b.x = wide ? W * 0.47 : W * 0.15;
						b.w = wide ? W * 0.22 : W * 0.33;
						if ( wide ) b.x += k * W * 0.28;
						else b.x += k * W * 0.47;
						b.y = wide ? H * 0.12 : H * 0.58;
						b.h = wide ? H * 0.6 : H * 0.26;
						chart( ctx, a, size, color );
						for ( let j = 0; j < 3; j ++ ) {

							w = WINDINGS[ j ];
							const end = Math.min( a.x1, stallOf() );
							trace( ctx, a, k === 0 ? speed : amps, faded( P.ink, 0.28 ), 1.3, SOLID, 2, 0, end );
							if ( k === 0 ) write( ctx, String( w.turns ), a.X( 0 ) + 6, a.Y( speed( 0 ) ) - size * 0.6, P.muted, Math.round( size * 0.8 ), 'left' );

						}

						w = mix;
						trace( ctx, a, k === 0 ? speed : amps, color, 2.6, SOLID, 2, 0, Math.min( a.x1, stallOf() ) );

					}

					const ry = wide ? H * 0.72 + size * 3.4 : H * 0.84 + size * 3.2, rx = wide ? W * 0.47 : W * 0.15;
					readings( ctx, rx, ry, [ perVolt( RPM / mix.ke ), P.c2, free( speed( 0 ) ), P.c2, stallText( V / mix.resistance, stallOf() ), P.c5 ], size );

				}
			} );
			fig.slider( windEl, 'wind', { label: 'Turns on each tooth', map: ( t ) => t * 2, unmap: ( x ) => x / 2, format: ( t ) => `${ Math.round( blend( t * 2, { noLoad: {} } ).turns ) } turns`, color: P.c0 } );
			fig.slider( voltsEl, 'volts', { label: 'Supply voltage', map: ( t ) => 1.5 + t * 1.5, unmap: ( x ) => ( x - 1.5 ) / 1.5, format: ( t ) => `${ ( 1.5 + t * 1.5 ).toFixed( 2 ) } volts`, color: P.c3 } );
			return fig;

		}
	}
];
