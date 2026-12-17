// Running down: the torch left on until its cells are spent, worked out from the model of the cell and checked against
// the maker's own discharge tests, and why a cell gives less charge the harder it is worked.
import { Vector3 } from 'naz.js';
import { Figure, Section, circle, circuit as draw2d, faded, labelSize, line, palette, place, reading, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage } from '../../common.js';
import { CELL, CAPACITY, LIGHTING, DISCHARGE, cellModel, emf, resistance } from './battery.js';

const END = DISCHARGE.charge[ DISCHARGE.charge.length - 1 ]; // A h at the end of the cell model's table
const HOURS = 26, SAMPLES = 521, DT = HOURS / ( SAMPLES - 1 ); // the run is kept every three minutes for 26 hours
const MAKER = 8.5; // hours, the maker's run time for the torch
const LIGHT_LAW = 3.4; // light goes as the lamp voltage to this power near its rated voltage
const THRESHOLD = 0.1; // the run ends when the light has fallen to a tenth of its start

/**
 * Discharges cells through a resistance on the circuit simulator: each cell is a battery whose voltage follows the
 * charge it has given, behind a resistor that is set to the cell's resistance at that charge before every step.
 *
 * @param {number} cells - One or two in series.
 * @param {number} ohms - The load.
 * @param {{volts: Float32Array, amps: Float32Array, ah: Float32Array}} out - Each cell's terminal voltage, the current
 *     and the charge drawn, every `DT` hours from switch-on.
 */
function discharge( cells, ohms, out ) {

	const c = new Circuit(), inner = [], batteries = [];
	let below = 0;
	for ( let i = 0; i < cells; i ++ ) {

		const plus = c.node(), terminal = c.node();
		batteries.push( c.battery( plus, below, { voltage: ( soc ) => emf( ( 1 - soc ) * END ), resistance: 0, capacity: END } ) );
		inner.push( c.resistor( plus, terminal, resistance( 0 ) ) );
		below = terminal;

	}

	const load = c.resistor( below, 0, ohms ), h = DT * 3600 / 6;
	for ( let k = 0; k < SAMPLES; k ++ ) {

		for ( let s = 0; s < ( k === 0 ? 1 : 6 ); s ++ ) {

			const ah = ( 1 - c.soc[ batteries[ 0 ] ] ) * END;
			for ( const r of inner ) c.setValue( r, resistance( ah ) );
			c.step( k === 0 ? 1e-3 : h );

		}

		out.amps[ k ] = c.current[ load ];
		out.volts[ k ] = c.voltage[ below ] / cells;
		out.ah[ k ] = ( 1 - c.soc[ batteries[ 0 ] ] ) * END;

	}

}

/** Arrays for one run. */
const run = () => ( { volts: new Float32Array( SAMPLES ), amps: new Float32Array( SAMPLES ), ah: new Float32Array( SAMPLES ) } );

/**
 * Value of a run's array at a time, joining its samples with straight lines.
 *
 * @param {Float32Array} values
 * @param {number} hours
 * @return {number}
 */
function at( values, hours ) {

	const u = Math.min( SAMPLES - 1, Math.max( 0, hours / DT ) ), i = Math.min( SAMPLES - 2, Math.floor( u ) );
	return values[ i ] + ( values[ i + 1 ] - values[ i ] ) * ( u - i );

}

/**
 * The frame of a plot: a box with ticks and numbers along the bottom and the left, and the names of its axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Array<number>} xs - Ticks along the bottom, as fractions of the width.
 * @param {Array<string>} xText
 * @param {Array<number>} ys - Ticks up the side, as fractions of the height.
 * @param {Array<string>} yText
 * @param {string} xName
 * @param {string} yName
 * @param {number} size - Of the text, px.
 */
function axes( ctx, box, xs, xText, ys, yText, xName, yName, size ) {

	const P = palette(), grid = faded( P.ink, 0.1 ), ink = faded( P.ink, 0.45 ), small = Math.round( size * 0.87 );
	for ( let i = 0; i < xs.length; i ++ ) {

		const x = box.x + box.w * xs[ i ];
		line( ctx, x, box.y, x, box.y + box.h, grid, 1 );
		write( ctx, xText[ i ], x, box.y + box.h + small * 0.95, P.muted, small );

	}

	for ( let i = 0; i < ys.length; i ++ ) {

		const y = box.y + box.h * ( 1 - ys[ i ] );
		line( ctx, box.x, y, box.x + box.w, y, grid, 1 );
		write( ctx, yText[ i ], box.x - 5, y, P.muted, small, 'right' );

	}

	line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, ink, 1.2 );
	line( ctx, box.x, box.y, box.x, box.y + box.h, ink, 1.2 );
	write( ctx, xName, box.x + box.w, box.y + box.h + small * 2.25, P.text, small, 'right' );
	write( ctx, yName, box.x, box.y - size * 0.85, P.text, size, 'left' );

}

/**
 * Strokes a curve sampled every `DT` hours into a plot, up to a time.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Float32Array} values
 * @param {number} low - Value at the bottom of the box.
 * @param {number} high - Value at the top.
 * @param {number} until - Hours.
 * @param {string} color
 * @param {number} width
 * @param {Array<number>} [dash]
 * @param {number} [power=1] - The values are drawn raised to this power, relative to the first.
 */
function curve( ctx, box, values, low, high, until, color, width, dash = SOLID, power = 1 ) {

	const n = Math.min( SAMPLES - 1, Math.floor( until / DT ) ), first = values[ 0 ];
	ctx.beginPath();
	for ( let i = 0; i <= n; i ++ ) {

		const v = power === 1 ? values[ i ] : Math.pow( Math.max( 0, values[ i ] / first ), power ) * 100;
		const x = box.x + box.w * i * DT / HOURS, y = box.y + box.h * ( 1 - ( Math.max( low, Math.min( high, v ) ) - low ) / ( high - low ) );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.setLineDash( dash );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();
	ctx.setLineDash( SOLID );

}

const SOLID = [], DASH = [ 6, 5 ];
const GOLD = '#B8901A'; // the light's yellow, darkened so that it reads on the paper
const HOUR_TICKS = [ 0, 5, 10, 15, 20, 25 ], HOUR_AT = HOUR_TICKS.map( ( h ) => h / HOURS ), HOUR_TEXT = HOUR_TICKS.map( String );
const VOLT_LOW = 0.5, VOLT_HIGH = 1.6, VOLT_TICKS = [ 0.6, 0.8, 1, 1.2, 1.4, 1.6 ], VOLT_AT = VOLT_TICKS.map( ( v ) => ( v - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) ), VOLT_TEXT = [ '0.6', '0.8', '1.0', '1.2', '1.4', '1.6' ];
const LIGHT_TICKS = [ 0, 25, 50, 75, 100 ], LIGHT_AT = LIGHT_TICKS.map( ( v ) => v / 100 ), LIGHT_TEXT = LIGHT_TICKS.map( String );

/** The time at which a run's light first falls to the threshold, hours, or Infinity. */
function runTime( volts ) {

	const first = volts[ 0 ], edge = first * Math.pow( THRESHOLD, 1 / LIGHT_LAW );
	for ( let i = 1; i < SAMPLES; i ++ ) if ( volts[ i ] <= edge ) return ( i - 1 + ( volts[ i - 1 ] - edge ) / ( volts[ i - 1 ] - volts[ i ] ) ) * DT;
	return Infinity;

}

// --- how much charge a cell gives at a steady current ---------------------------------

/**
 * A cell as two connected stores of charge: one that the reaction can draw on at once, and one that reaches it only
 * as fast as a flow proportional to the difference in their levels allows. The three numbers are fitted to the maker's
 * four capacities, which they meet within 0.32 A h; the cell is counted as spent when the first store is empty.
 */
const WELLS = { total: 17.86, ready: 0.358, rate: 0.01835 }; // A h, fraction, per hour

/**
 * The charge in each store after a time at a steady current, from the model's exact solution.
 *
 * @param {number} amps
 * @param {number} hours
 * @param {Object} out - Receives `ready` and `held`, A h.
 * @return {Object} out
 */
function wells( amps, hours, out ) {

	const { total, ready: c, rate } = WELLS, k = rate / ( c * ( 1 - c ) ), e = Math.exp( - k * hours ), ramp = k * hours - 1 + e;
	out.ready = c * total * e + ( total * k * c - amps ) * ( 1 - e ) / k - amps * c * ramp / k;
	out.held = ( 1 - c ) * total * e + total * ( 1 - c ) * ( 1 - e ) - amps * ( 1 - c ) * ramp / k;
	return out;

}

const _w = {};

/** Hours until the store the reaction draws on runs dry at a steady current. */
function lifetime( amps ) {

	let lo = 0, hi = WELLS.total / amps;
	for ( let i = 0; i < 60; i ++ ) {

		const mid = ( lo + hi ) / 2;
		if ( wells( amps, mid, _w ).ready > 0 ) lo = mid;
		else hi = mid;

	}

	return lo;

}

const DRAIN_LOW = 0.02, DRAIN_HIGH = 1, DRAIN_TICKS = [ 0.02, 0.05, 0.1, 0.2, 0.5, 1 ], DRAIN_TEXT = [ '20', '50', '100', '200', '500', '1000' ];
const toLog = ( amps ) => Math.log( amps / DRAIN_LOW ) / Math.log( DRAIN_HIGH / DRAIN_LOW );
const DRAIN_AT = DRAIN_TICKS.map( toLog );
const TORCH = 0.71; // A, the mean current of the heavier lighting test, which is the torch's load on each cell

// --- figures ---------------------------------------------------------------------------------

export const figures = [
	{
		id: 'life-run',
		title: 'The torch left on',
		text: 'Leave the torch on and each cell’s <span class="naz-c1">voltage</span> sags hour by hour as the voltage behind it falls and the resistance inside it grows, so the lamp dims, and the model that does this follows the maker’s two lighting tests, drawn in grey, to within a few hundredths of a volt, yet it keeps the lamp above a tenth of its first <span class="naz-c0">light</span> for about eighteen hours, twice the maker’s eight and a half, because those tests rest the cells between spells and the lamp’s current is not published, so the lamp’s resistance, which is only assumed, can be changed to see how much it matters.',
		controls: [ 'slider', 'slider' ],
		build( container, timeEl, lampEl ) {

			const P = palette(), s = stage( { euler: [ 0.42, - 0.3, 0 ], drag: false } ), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
			const rear = cellModel(), front = cellModel(), lampAt = new Vector3( CELL.height + 14, 0, 0 );
			for ( const [ cell, x ] of [[ rear, - CELL.height ], [ front, 0 ]] ) {

				cell.root.rotation.z = - Math.PI / 2; // lying down, the positive end towards the lamp
				cell.root.position.x = x;
				s.root.add( cell.root );
				cell.cut( section );

			}

			const torch = run(), tests = [ run(), run() ];
			for ( let i = 0; i < 2; i ++ ) discharge( 1, LIGHTING[ i ].ohms, tests[ i ] );
			const pane = { width: 0, height: 0, left: 0, top: 0 }, left = { x: 0, y: 0, w: 0, h: 0 }, right = { x: 0, y: 0, w: 0, h: 0 };
			const pip = { x: 0, y: 0, z: 0, visible: false }, tail = { x: 0, y: 0, z: 0, visible: false }, bulb = { x: 0, y: 0, z: 0, visible: false };
			const hoursText = reading( '{0} h on', 1 ), voltsText = reading( '{0} V per cell', 2 ), ampsText = reading( '{0} A', 2 ), lightText = reading( 'light {0} %', 0 ), ahText = reading( '{0} A h drawn', 1 );
			const endText = reading( 'model, {0} h', 1 ), lampText = reading( 'lamp {0} Ω', 1 );
			let ends = 0, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.56 : 1.22,
				label: 'Two cells cut open lighting a lamp, with their voltage and the light plotted over the hours the torch is left on',
				params: { hours: 4, lamp: 3 },
				setup( f ) {

					discharge( 2, f.params.lamp, torch );
					ends = runTime( torch.volts );

				},
				onParam( f, key ) {

					if ( key !== 'lamp' ) return;
					discharge( 2, f.params.lamp, torch );
					ends = runTime( torch.volts );

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), t = f.params.hours;
					const volts = at( torch.volts, t ), amps = at( torch.amps, t ), ah = at( torch.ah, t ), light = Math.pow( volts / torch.volts[ 0 ], LIGHT_LAW );

					// the two cells, their zinc and manganese dioxide turning as they are used
					pane.left = 0;
					pane.top = 0;
					pane.width = W * ( wide ? 0.84 : 0.9 );
					pane.height = H * ( wide ? 0.3 : 0.2 );
					rear.use( ah / 17.5 );
					front.use( ah / 17.5 );
					s.frame( pane, Math.max( CELL.radius * 1.75, ( CELL.height + 22 ) * pane.height / pane.width ), CENTRE );
					section.update();
					f.renderScene( s.scene, s.camera, pane.left, pane.top, pane.width, pane.height );

					// the rest of the loop: from the front cell's pip to the lamp, and back from the lamp to the rear cell's flat end
					place( pane, s.root, s.camera, CELL.height, 0, 0, pip );
					place( pane, s.root, s.camera, - CELL.height, 0, 0, tail );
					place( pane, s.root, s.camera, lampAt.x, lampAt.y, lampAt.z, bulb );
					const under = pane.top + pane.height * 0.97;
					ctx.lineJoin = 'round';
					ctx.beginPath();
					ctx.moveTo( pip.x, pip.y );
					ctx.lineTo( bulb.x, bulb.y );
					ctx.lineTo( bulb.x, under );
					ctx.lineTo( tail.x - 8, under );
					ctx.lineTo( tail.x - 8, tail.y );
					ctx.lineTo( tail.x, tail.y );
					ctx.strokeStyle = faded( P.ink, 0.7 );
					ctx.lineWidth = 2;
					ctx.stroke();
					const glow = Math.min( 1, light );
					// the beam, fading out in slices before it reaches the edge
					const reach = W - 4 - bulb.x, spread = pane.height * 0.42;
					ctx.fillStyle = faded( P.c0, 0.5 );
					for ( let i = 0; i < 10; i ++ ) {

						const a = i / 10, b = ( i + 1 ) / 10, x0 = bulb.x + 6 + reach * a, x1 = bulb.x + 6 + reach * b;
						ctx.globalAlpha = 0.55 * glow * ( 1 - a );
						ctx.beginPath();
						ctx.moveTo( x0, bulb.y - 6 - spread * a );
						ctx.lineTo( x1, bulb.y - 6 - spread * b );
						ctx.lineTo( x1, bulb.y + 6 + spread * b );
						ctx.lineTo( x0, bulb.y + 6 + spread * a );
						ctx.fill();

					}

					ctx.globalAlpha = 1;
					draw2d.lamp( ctx, bulb.x, bulb.y, fs * 0.75, glow, P.c0 );

					// the readings
					const row = pane.top + pane.height + fs * ( wide ? 1.1 : 0.9 );
					if ( wide ) {

						write( ctx, hoursText( t ), W * 0.08, row, P.text, fs );
						write( ctx, voltsText( volts ), W * 0.25, row, P.c1, fs );
						write( ctx, ampsText( amps ), W * 0.4, row, P.text, fs );
						write( ctx, ahText( ah ), W * 0.55, row, P.text, fs );
						write( ctx, lightText( light * 100 ), W * 0.71, row, GOLD, fs );
						write( ctx, lampText( f.params.lamp ), W * 0.88, row, P.muted, fs );

					} else {

						write( ctx, hoursText( t ), W * 0.17, row, P.text, fs );
						write( ctx, voltsText( volts ), W * 0.5, row, P.c1, fs );
						write( ctx, ampsText( amps ), W * 0.83, row, P.text, fs );
						write( ctx, ahText( ah ), W * 0.25, row + fs * 1.4, P.text, fs );
						write( ctx, lightText( light * 100 ), W * 0.58, row + fs * 1.4, GOLD, fs );
						write( ctx, lampText( f.params.lamp ), W * 0.86, row + fs * 1.4, P.muted, fs );

					}

					// volts across each cell: the maker's tests in grey, the model on the same loads dashed, the torch bold
					left.x = W * ( wide ? 0.08 : 0.13 );
					left.y = wide ? H * 0.47 : H * 0.33;
					left.w = W * ( wide ? 0.39 : 0.82 );
					left.h = H * ( wide ? 0.38 : 0.23 );
					right.x = wide ? W * 0.58 : left.x;
					right.y = wide ? left.y : H * 0.69;
					right.w = left.w;
					right.h = left.h;
					axes( ctx, left, HOUR_AT, HOUR_TEXT, VOLT_AT, VOLT_TEXT, 'hours on', 'volts across each cell', fs );
					for ( let i = 0; i < 2; i ++ ) {

						const test = LIGHTING[ i ];
						ctx.beginPath();
						for ( let k = 0; k < test.hours.length; k ++ ) {

							const x = left.x + left.w * test.hours[ k ] / HOURS, y = left.y + left.h * ( 1 - ( test.volts[ k ] - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) );
							k === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.strokeStyle = faded( P.ink, 0.3 );
						ctx.lineWidth = 4;
						ctx.stroke();
						for ( let k = 1; k < test.hours.length; k ++ ) circle( ctx, left.x + left.w * test.hours[ k ] / HOURS, left.y + left.h * ( 1 - ( test.volts[ k ] - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) ), 3.2, P.paper, faded( P.ink, 0.55 ), 1.4 );
						curve( ctx, left, tests[ i ].volts, VOLT_LOW, VOLT_HIGH, test.hours[ test.hours.length - 1 ], P.c1, 1.4, DASH );

					}

					write( ctx, '1.5 Ω test', left.x + left.w * 16.9 / HOURS, left.y + left.h * ( 1 - ( 0.78 - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) ), P.muted, Math.round( fs * 0.85 ), 'left' );
					write( ctx, '2.2 Ω test', left.x + left.w * 25.6 / HOURS, left.y + left.h * ( 1 - ( 0.88 - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) ), P.muted, Math.round( fs * 0.85 ), 'right' );
					curve( ctx, left, torch.volts, VOLT_LOW, VOLT_HIGH, t, P.c1, 3 );
					const cx = left.x + left.w * t / HOURS;
					line( ctx, cx, left.y, cx, left.y + left.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, cx, left.y + left.h * ( 1 - ( Math.max( VOLT_LOW, volts ) - VOLT_LOW ) / ( VOLT_HIGH - VOLT_LOW ) ), 5, P.c1, P.paper, 2 );

					// the light, with the threshold and the maker's run time
					axes( ctx, right, HOUR_AT, HOUR_TEXT, LIGHT_AT, LIGHT_TEXT, 'hours on', 'light, percent of the first', fs );
					const ty = right.y + right.h * ( 1 - THRESHOLD );
					line( ctx, right.x, ty, right.x + right.w, ty, faded( P.ink, 0.5 ), 1, DASH );
					const mx = right.x + right.w * MAKER / HOURS;
					line( ctx, mx, right.y, mx, right.y + right.h, faded( P.c5, 0.7 ), 1.5, DASH );
					write( ctx, 'maker’s run time, 8 h 30 min', mx + 5, right.y + fs * 0.7, P.c5, Math.round( fs * 0.85 ), 'left' );
					curve( ctx, right, torch.volts, 0, 100, t, GOLD, 3, SOLID, LIGHT_LAW );
					const lx = right.x + right.w * t / HOURS;
					line( ctx, lx, right.y, lx, right.y + right.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, lx, right.y + right.h * ( 1 - Math.min( 1, light ) ), 5, P.c0, P.paper, 2 );
					if ( ends < HOURS ) {

						const ex = right.x + right.w * ends / HOURS, alpha = smoothstep( ends - 0.5, ends, t ), late = ex > right.x + right.w * 0.7;
						circle( ctx, ex, ty, 4, P.c5, null );
						write( ctx, endText( ends ), late ? ex - 6 : ex + 6, ty - fs * 0.9, P.text, Math.round( fs * 0.85 ), late ? 'right' : 'left', 0.45 + 0.55 * alpha );

					}

				}
			} );
			fig.slider( timeEl, 'hours', { label: 'Hours the torch has been on', color: P.c1, map: ( v ) => v * HOURS, unmap: ( h ) => h / HOURS, format: ( v ) => `${ ( v * HOURS ).toFixed( 1 ) } hours` } );
			fig.slider( lampEl, 'lamp', { label: 'Resistance of the hot lamp, assumed', color: P.c3, map: ( v ) => 2 + 3 * v, unmap: ( r ) => ( r - 2 ) / 3, format: ( v ) => `${ ( 2 + 3 * v ).toFixed( 1 ) } Ω` } );
			return fig;

		}
	},
	{
		id: 'life-drain',
		title: 'Less charge at a heavier drain',
		text: 'The harder a cell is worked the less charge it gives before it is spent, 17.5 ampere hours at 25 milliamperes but only 9.2 at half an ampere in the maker’s <span class="naz-c3">tests</span>, because the reaction needs water and hydroxide ions at the surface of every grain and leaves its products there, so at a high current the material near the surface is used up before more can reach it, which a model of two connected stores of charge, one <span class="naz-c2">ready</span> and one <span class="naz-c4">held back</span> and seeping into the first, captures closely enough to give the torch’s own share.',
		controls: [ 'slider' ],
		build( container, drainEl ) {

			const P = palette(), CURVE = 120, capacity = new Float32Array( CURVE ), box = { x: 0, y: 0, w: 0, h: 0 }, store = {};
			for ( let i = 0; i < CURVE; i ++ ) {

				const amps = DRAIN_LOW * Math.pow( DRAIN_HIGH / DRAIN_LOW, i / ( CURVE - 1 ) );
				capacity[ i ] = lifetime( amps ) * amps;

			}

			const drainText = reading( '{0} mA', 0 ), capText = reading( '{0} A h before it is spent', 1 ), hoursText = reading( 'after {0} hours', 1 ), leftText = reading( '{0} A h left stranded', 1 );
			let span = 1, clock = 0, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.7 : 1.75,
				animated: true,
				label: 'The charge a cell gives against the current drawn, with two connected stores of charge emptying at that current',
				params: { amps: 0.5 },
				setup( f ) {

					span = lifetime( f.params.amps );

				},
				onParam( f ) {

					span = lifetime( f.params.amps );
					clock = 0;

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					clock = ( clock + dt ) % 7;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), amps = f.params.amps;
					box.x = W * ( wide ? 0.08 : 0.14 );
					box.y = H * ( wide ? 0.12 : 0.08 );
					box.w = W * ( wide ? 0.46 : 0.8 );
					box.h = H * ( wide ? 0.66 : 0.38 );
					axes( ctx, box, DRAIN_AT, DRAIN_TEXT, CAP_AT, CAP_TEXT, 'current drawn, mA', 'charge to 0.8 V, A h', fs );
					const Y = ( ah ) => box.y + box.h * ( 1 - ah / 20 );
					// the maker's bars
					for ( let i = 0; i < CAPACITY.amps.length; i ++ ) {

						const x = box.x + box.w * toLog( CAPACITY.amps[ i ] ), w = box.w * 0.045;
						ctx.fillStyle = faded( P.c3, 0.35 );
						ctx.fillRect( x - w / 2, Y( CAPACITY.ah[ i ] ), w, box.y + box.h - Y( CAPACITY.ah[ i ] ) );
						ctx.strokeStyle = P.c3;
						ctx.lineWidth = 1.2;
						ctx.strokeRect( x - w / 2, Y( CAPACITY.ah[ i ] ), w, box.y + box.h - Y( CAPACITY.ah[ i ] ) );

					}

					// the model's curve through them
					ctx.beginPath();
					for ( let i = 0; i < CURVE; i ++ ) i === 0 ? ctx.moveTo( box.x + box.w * i / ( CURVE - 1 ), Y( capacity[ i ] ) ) : ctx.lineTo( box.x + box.w * i / ( CURVE - 1 ), Y( capacity[ i ] ) );
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					// the torch's load, and the current chosen
					const tx = box.x + box.w * toLog( TORCH );
					line( ctx, tx, box.y, tx, box.y + box.h, faded( P.c1, 0.7 ), 1.4, DASH );
					write( ctx, 'the torch', tx - 4, box.y + fs * 0.7, P.c1, Math.round( fs * 0.85 ), 'right' );
					const ax = box.x + box.w * toLog( amps ), cap = span * amps;
					line( ctx, ax, box.y, ax, box.y + box.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, ax, Y( cap ), 5.5, P.c2, P.paper, 2 );
					write( ctx, 'maker', box.x + box.w * toLog( 0.025 ) + box.w * 0.03, Y( 17.5 ) - fs * 0.2, P.c3, Math.round( fs * 0.85 ), 'left' );
					write( ctx, 'model', box.x + box.w * 0.82, Y( capacity[ Math.round( 0.82 * ( CURVE - 1 ) ) ] ) - fs * 0.9, P.c2, Math.round( fs * 0.85 ), 'center' );

					// the two stores, emptied over the cell's life at this current, shown again and again
					const u = Math.min( 1, clock / 5.5 ), hours = u * span;
					wells( amps, hours, store );
					const ready = Math.max( 0, store.ready ), held = Math.max( 0, store.held );
					const gx = wide ? W * 0.62 : W * 0.12, gy = wide ? H * 0.2 : H * 0.66, gw = wide ? W * 0.34 : W * 0.76, gh = wide ? H * 0.5 : H * 0.2;
					const aw = gw * 0.85 * WELLS.ready, bw = gw * 0.85 * ( 1 - WELLS.ready ), gap = gw * 0.15, full = WELLS.total;
					const ra = ready / ( WELLS.ready * full ), rb = held / ( ( 1 - WELLS.ready ) * full ), bottom = gy + gh;
					// the pipe between them, with the flow through it
					ctx.fillStyle = faded( P.c4, 0.25 );
					ctx.fillRect( gx + aw, bottom - gh * 0.08, gap, gh * 0.06 );
					ctx.fillStyle = faded( P.c2, 0.5 );
					ctx.fillRect( gx, bottom - gh * ra, aw, gh * ra );
					ctx.fillStyle = faded( P.c4, 0.5 );
					ctx.fillRect( gx + aw + gap, bottom - gh * rb, bw, gh * rb );
					ctx.strokeStyle = faded( P.ink, 0.7 );
					ctx.lineWidth = 1.5;
					ctx.strokeRect( gx, gy, aw, gh );
					ctx.strokeRect( gx + aw + gap, gy, bw, gh );
					if ( rb > ra ) {

						PIPE[ 0 ] = gx + aw + gap;
						PIPE[ 1 ] = PIPE[ 3 ] = bottom - gh * 0.05;
						PIPE[ 2 ] = gx + aw;
						draw2d.charge( ctx, PIPE, clock * 40 * Math.sqrt( rb - ra ), P.c4, { gap: 9, radius: 2.2 } );

					}

					// the tap that the torch draws from
					line( ctx, gx + aw * 0.5, bottom, gx + aw * 0.5, bottom + fs * 1.2, P.ink, 2 );
					write( ctx, 'ready', gx + aw / 2, gy - fs * 0.8, P.c2, fs );
					write( ctx, 'held back', gx + aw + gap + bw / 2, gy - fs * 0.8, P.c4, fs );
					write( ctx, drainText( amps * 1000 ), gx + aw * 0.5 + 8, bottom + fs * 1.1, P.text, Math.round( fs * 0.9 ), 'left' );
					write( ctx, hoursText( hours ), gx + gw, bottom + fs * 1.1, P.text, Math.round( fs * 0.9 ), 'right' );
					write( ctx, capText( cap ), wide ? box.x + box.w * 0.5 : W / 2, wide ? H * 0.93 : box.y + box.h + fs * 3.4, P.c2, fs );
					write( ctx, leftText( wells( amps, span, store ).held ), gx + gw / 2, bottom + fs * 2.6, P.c4, Math.round( fs * 0.9 ), 'center', smoothstep( 0.9, 1, u ) );

				}
			} );
			fig.slider( drainEl, 'amps', { label: 'Steady current drawn from the cell', color: P.c2, map: ( v ) => DRAIN_LOW * Math.pow( DRAIN_HIGH / DRAIN_LOW, v ), unmap: ( a ) => toLog( a ), format: ( v ) => `${ Math.round( 1000 * DRAIN_LOW * Math.pow( DRAIN_HIGH / DRAIN_LOW, v ) ) } mA` } );
			return fig;

		}
	}
];

const CENTRE = new Vector3( 7, 0, 0 );
const CAP_AT = [ 0, 0.25, 0.5, 0.75, 1 ], CAP_TEXT = [ '0', '5', '10', '15', '20' ];
const PIPE = new Float32Array( 4 );
