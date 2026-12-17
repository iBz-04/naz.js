// Resistance and heat: the barrel, a copper strip and the lamp's filament measured against R = ρ L / A, current against
// voltage for a plain resistor and for the lamp, and the power that each part of the torch turns into heat.
import { Mesh, Vector3 } from 'naz.js';
import { Figure, circle, faded, feather, labelSize, line, palette, place, reading, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { TORCH, TorchModel } from './model.js';
import { LAMP, RESISTIVITY, SIGMA, resistivity, torchLamp } from './bulb.js';
import { resistance as cellResistance } from './battery.js';

// --- the three conductors ------------------------------------------------------------------------------

/** Resistivity at 20 °C, Ω m: copper, and pure aluminium, since the barrel's alloy is not published. */
const COPPER = 1.68e-8, ALUMINIUM = 2.65e-8;

/**
 * The barrel, from the lamp holder to the tail cap where the current runs along it, through a wall whose 35 mm bore is
 * assumed; the copper strip from the switch to the lamp, 23 mm long in the torch's model and 2.5 by 0.4 mm in section, both
 * assumed; and the lamp's filament, the worked example sized from the documented stand-in lamp's rating. Lengths in metres.
 */
const CONDUCTORS = {
	barrel: { length: 0.178, area: Math.PI * ( 19.835 ** 2 - 17.5 ** 2 ) * 1e-6, rho: () => ALUMINIUM },
	strip: { length: 0.023, area: 2.5e-3 * 0.4e-3, rho: () => COPPER },
	filament: { length: LAMP.wireLength * 1e-3, area: Math.PI * ( LAMP.wire * 1e-3 ) ** 2 / 4, rho: ( T ) => resistivity( T ) * 1e-8 }
};

/** R = ρ L / A. */
const ohms = ( c, T = 293 ) => c.rho( T ) * c.length / c.area;

// --- the filament as a heated wire ----------------------------------------------------------------------

const ROOM = 293, RADIATES = LAMP.emissivity * SIGMA * LAMP.area; // the wire radiates RADIATES ( T⁴ − ROOM⁴ ) watts
const filamentOhms = ( T ) => LAMP.cold * resistivity( T ) / RESISTIVITY[ 0 ][ 1 ];

/**
 * The temperature at which the filament radiates exactly the power that a voltage across it puts in.
 *
 * @param {number} volts
 * @return {number} K.
 */
function settled( volts ) {

	let low = ROOM, high = 3650;
	for ( let i = 0; i < 48; i ++ ) {

		const T = ( low + high ) / 2;
		if ( volts * volts / filamentOhms( T ) > RADIATES * ( T ** 4 - ROOM ** 4 ) ) low = T;
		else high = T;

	}

	return low;

}

// the settled filament's resistance at every voltage up to 3.2 V, worked out once
const VMAX = 3.2, STEPS = 640, LAMP_OHMS = new Float32Array( STEPS + 1 );
for ( let i = 0; i <= STEPS; i ++ ) LAMP_OHMS[ i ] = filamentOhms( settled( VMAX * i / STEPS ) );

/** The hot filament's resistance when a voltage stands across it, Ω. */
function lampOhms( volts ) {

	const u = Math.max( 0, Math.min( 1, volts / VMAX ) ) * STEPS, i = Math.min( STEPS - 1, Math.floor( u ) );
	return LAMP_OHMS[ i ] + ( LAMP_OHMS[ i + 1 ] - LAMP_OHMS[ i ] ) * ( u - i );

}

// --- text ------------------------------------------------------------------------------------------------

const SUPER = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/**
 * A quantity in the unit with the prefix that suits its size, made again only when what it shows changes.
 *
 * @param {string} unit
 * @param {number} [figures=3] - Significant figures.
 * @param {string} [before=''] - Written in front of the number.
 * @return {function(number):string}
 */
function quantity( unit, figures = 3, before = '' ) {

	const prefixes = [[ 1, '' ], [ 1e-3, 'm' ], [ 1e-6, 'µ' ], [ 1e-9, 'n' ]];
	let key = NaN, text = '';
	return ( value ) => {

		let p = 0;
		while ( p < prefixes.length - 1 && Math.abs( value ) < prefixes[ p ][ 0 ] * 0.9995 ) p ++;
		const scaled = value / prefixes[ p ][ 0 ], digits = Math.max( 0, figures - 1 - Math.floor( Math.log10( Math.max( 1e-12, Math.abs( scaled ) ) ) ) );
		const shown = Math.round( scaled * Math.pow( 10, digits ) ) * 16 + p * 4 + digits;
		if ( shown !== key ) {

			key = shown;
			text = `${ before }${ scaled.toFixed( digits ) } ${ prefixes[ p ][ 1 ] }${ unit }`;

		}

		return text;

	};

}

/**
 * A resistivity, as `ρ = 2.65 × 10⁻⁸ Ω m`, and the temperature it holds at if one is given, made again only when what it
 * shows changes.
 *
 * @return {function(number, number=):string} Receives Ω m and, if it is to be shown, kelvin.
 */
function rhoText() {

	let key = NaN, text = '';
	return ( rho, T = - 1 ) => {

		const shown = Math.round( rho * 1e10 ) * 1e5 + Math.round( T );
		if ( shown !== key ) {

			key = shown;
			const power = Math.floor( Math.log10( rho ) ), lead = rho / Math.pow( 10, power ), exp = String( power ).split( '' ).map( ( c ) => SUPER[ c ] ).join( '' );
			text = `ρ = ${ lead.toFixed( 2 ) } × 10${ exp } Ω m${ T >= 0 ? ` at ${ Math.round( T ) } K` : '' }`;

		}

		return text;

	};

}

/**
 * How many times one resistance is another, to the nearest thousand and with its thousands marked, made again only when it
 * changes.
 *
 * @return {function(number):string}
 */
function timesText() {

	let key = NaN, text = '';
	return ( ratio ) => {

		const shown = Math.round( ratio / 1000 ) * 1000;
		if ( shown !== key ) {

			key = shown;
			text = `the filament has ${ shown.toLocaleString( 'en-GB' ) } times the barrel's resistance`;

		}

		return text;

	};

}

// --- drawing helpers -------------------------------------------------------------------------------------

const _pane = { width: 0, height: 0 }; // stands in for a figure when a camera is framed to part of one
const _at = { x: 0, y: 0, z: 0, visible: false };
const SCALES = [ 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05 ], SCALE_NAMES = SCALES.map( ( s ) => `${ s } mm` );

/**
 * A scale bar, the longest of a set of round lengths that fits in a width.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left end.
 * @param {number} y
 * @param {number} perMillimetre - Pixels in a millimetre.
 * @param {number} room - The most it may be, px.
 * @param {string} color
 * @param {number} size - Of the text.
 */
function scaleBar( ctx, x, y, perMillimetre, room, color, size ) {

	let k = 0;
	while ( k < SCALES.length - 1 && SCALES[ k ] * perMillimetre > room ) k ++;
	const length = SCALES[ k ] * perMillimetre;
	line( ctx, x, y, x + length, y, color, 2 );
	line( ctx, x, y - 4, x, y + 4, color, 1.5 );
	line( ctx, x + length, y - 4, x + length, y + 4, color, 1.5 );
	write( ctx, SCALE_NAMES[ k ], x + length + 7, y, color, size, 'left' );

}

/**
 * A box for a plot with its axes: lines along the left and the bottom, a tick and a number at each division, and the name of
 * each axis.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o - Made once, when the figure is built.
 * @param {Array<Array>} o.across - [ value, text ] of each division along the bottom.
 * @param {Array<Array>} o.up - [ value, text ] of each division up the side.
 * @param {Array<number>} o.x - The range along the bottom, [ from, to ].
 * @param {Array<number>} o.y - The range up the side.
 * @param {string} o.xName
 * @param {string} o.yName
 * @param {boolean} [o.log=false] - The bottom axis is a scale of the logarithm of the value.
 */
function axes( ctx, b, o ) {

	const P = palette(), size = labelSize( 13 ), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 ), x = o.x, y = o.y;
	for ( let i = 0; i < o.across.length; i ++ ) {

		const v = o.across[ i ][ 0 ], u = ( ( o.log ? Math.log10( v ) : v ) - x[ 0 ] ) / ( x[ 1 ] - x[ 0 ] ), px = b.x + b.w * u;
		if ( u > 0 ) line( ctx, px, b.y, px, b.y + b.h, faint, 1 );
		line( ctx, px, b.y + b.h, px, b.y + b.h + 4, ink, 1 );
		write( ctx, o.across[ i ][ 1 ], px, b.y + b.h + size * 0.95, P.muted, size );

	}

	for ( let i = 0; i < o.up.length; i ++ ) {

		const v = o.up[ i ][ 0 ], py = b.y + b.h - b.h * ( v - y[ 0 ] ) / ( y[ 1 ] - y[ 0 ] );
		if ( v !== y[ 0 ] ) line( ctx, b.x, py, b.x + b.w, py, faint, 1 );
		line( ctx, b.x - 4, py, b.x, py, ink, 1 );
		write( ctx, o.up[ i ][ 1 ], b.x - 7, py, P.muted, size, 'right' );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	if ( o.xName ) write( ctx, o.xName, b.x + b.w, b.y + b.h + size * 2.25, P.muted, size, 'right' );
	if ( o.yName ) write( ctx, o.yName, b.x, b.y - size * 0.9, P.muted, size, 'left' );

}

/**
 * A lamp as it is drawn in a circuit diagram, a circle with a cross, lit by its glow.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color - Of its light.
 * @param {number} strength - 0 to 1.
 */
function lampSymbol( ctx, x, y, r, color, strength ) {

	const P = palette(), before = ctx.globalAlpha;
	for ( let i = 6; i >= 1; i -- ) {

		ctx.globalAlpha = before * strength * 0.09;
		circle( ctx, x, y, r * ( 1 + i * 0.22 ), color );

	}

	ctx.globalAlpha = before;
	circle( ctx, x, y, r, P.paper );
	ctx.globalAlpha = before * strength;
	circle( ctx, x, y, r, color );
	ctx.globalAlpha = before;
	const d = r * 0.7071;
	line( ctx, x - d, y - d, x + d, y + d, P.ink, 2 );
	line( ctx, x - d, y + d, x + d, y - d, P.ink, 2 );
	circle( ctx, x, y, r, null, P.ink, 2.5 );

}

/**
 * A meter as it is drawn in a circuit diagram, a circle with its letter, and its reading beside it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} letter
 * @param {string} text
 * @param {string} color
 * @param {number} size
 * @param {string} side - Where the reading goes: 'left', 'right' or 'above' the meter.
 */
function meter( ctx, x, y, r, letter, text, color, size, side ) {

	const P = palette();
	circle( ctx, x, y, r, P.paper, P.ink, 2 );
	write( ctx, letter, x, y + 0.5, P.ink, size );
	if ( side === 'above' ) write( ctx, text, x, y - r - size * 0.9, color, size );
	else write( ctx, text, x + ( side === 'left' ? - r - 6 : r + 6 ), y, color, size, side === 'left' ? 'right' : 'left' );

}

// --- figures -----------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'ohm-parts',
		title: 'Three conductors',
		text: 'A conductor\'s resistance is its material\'s resistivity times its length divided by the area of its cross-section, R = ρL/A, so the fat aluminium <span class="naz-c3">barrel</span> has only about seventeen millionths of an ohm along its 178 millimetres and the thin copper <span class="naz-c4">strip</span> about four ten-thousandths of an ohm, while the tungsten <span class="naz-c1">filament</span>, a wire about five hundredths of a millimetre thick and ten long when unwound, has about a third of an ohm cold and nearly five ohms at the white heat the slider takes it to, because tungsten\'s resistivity grows with its temperature, the barrel\'s bore, the strip\'s section and pure aluminium for the barrel all being assumed, and the filament being the worked example sized from the documented stand-in lamp.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), torch = new TorchModel(), lamp = torchLamp( { filament: P.c1 } );
			const pieces = [
				{ key: 'barrel', name: 'barrel', material: 'aluminium', object: torch.barrel, color: P.c3, s: stage( { euler: [ 0.5, - 0.5, 0 ] } ) },
				{ key: 'strip', name: 'strip', material: 'copper', object: torch.stripFront, color: P.c4 },
				{ key: 'filament', name: 'filament', material: 'tungsten', object: lamp.filament, color: P.c1 }
			];
			const control = pieces[ 0 ].s.control;
			for ( const p of pieces ) {

				if ( ! p.s ) p.s = stage();
				p.s.root.add( p.object );
				p.object.position.set( 0, 0, 0 );
				p.object.updateMatrixWorld( true );
				// measured from the part's own solid alone, leaving out the faces a section would add
				p.object.geometry.computeBoundingBox();
				p.centre = p.object.geometry.boundingBox.getCenter( new Vector3() );
				p.keep = keeper( new Mesh( p.object.geometry ), p.centre );
				p.rho = rhoText();
				p.R = quantity( 'Ω', 3, 'R = ' );
				p.title = `${ p.name }, ${ p.material }`;
				p.L = `L = ${ ( CONDUCTORS[ p.key ].length * 1e3 ).toFixed( p.key === 'filament' ? 1 : 0 ) } mm`;
				const area = CONDUCTORS[ p.key ].area * 1e6;
				p.size = `${ p.L },  A = ${ area >= 10 ? area.toFixed( 0 ) : area >= 0.1 ? area.toFixed( 1 ) : area.toFixed( 4 ) } mm²`;

			}

			const ratio = timesText();
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 2.1,
				control,
				label: 'The torch\'s barrel, a copper strip and the lamp\'s filament side by side, each with its resistivity, length, cross-section and resistance',
				params: { T: LAMP.temperature },
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 14 ), T = f.params.T;
					for ( let i = 0; i < 3; i ++ ) {

						const p = pieces[ i ], c = CONDUCTORS[ p.key ];
						// a column each on a wide figure, a row each on a narrow one
						const x = wide ? f.width * i / 3 : 0, y = wide ? 0 : ( f.height - size * 2.4 ) * i / 3, w = wide ? f.width / 3 : f.width * 0.5, h = wide ? f.height - size * 8.6 : ( f.height - size * 2.4 ) / 3;
						_pane.width = w;
						_pane.height = h;
						const half = p.keep( _pane ) * 1.08;
						p.s.frame( _pane, half, p.centre, control.quaternion );
						f.renderScene( p.s.scene, p.s.camera, x, y, w, h );
						scaleBar( ctx, x + size * 1.2, y + h - size * 0.4, h / ( 2 * half ), w * 0.4, P.muted, size * 0.85 );

						// what it is made of and its resistance
						const tx = wide ? x + w / 2 : f.width * 0.52, ty = wide ? h + size * 1.2 : y + h / 2 - size * 3.2, align = wide ? 'center' : 'left';
						const rho = c.rho( T );
						write( ctx, p.title, tx, ty, p.color, size * 1.05, align );
						write( ctx, p.rho( rho, p.key === 'filament' ? T : - 1 ), tx, ty + size * 1.5, P.text, size * 0.9, align );
						write( ctx, p.size, tx, ty + size * 2.8, P.text, size * 0.9, align );
						write( ctx, p.R( ohms( c, T ) ), tx, ty + size * 4.4, p.color, size * 1.25, align );

					}

					const ratioValue = ohms( CONDUCTORS.filament, T ) / ohms( CONDUCTORS.barrel );
					write( ctx, ratio( ratioValue ), f.width / 2, f.height - size * 1.1, P.muted, size * 0.95 );

				}
			} );
			fig.slider( sliderEl, 'T', {
				label: 'Temperature of the filament',
				map: ( t ) => ROOM + t * ( LAMP.temperature - ROOM ),
				unmap: ( T ) => ( T - ROOM ) / ( LAMP.temperature - ROOM ),
				format: ( t ) => `${ Math.round( ROOM + t * ( LAMP.temperature - ROOM ) ) } kelvin`,
				color: P.c1
			} );
			return fig;

		}
	},
	{
		id: 'ohm-meter',
		title: 'Measuring current against voltage',
		text: 'Turn up the <span class="naz-c3">voltage</span> across a part and read the current through it, and a plain <span class="naz-c2">resistor</span> of 4.76 ohms leaves its readings on a straight line, since its resistance V/I stays the same, which is Ohm\'s law, while the <span class="naz-c1">lamp</span> leaves a curve that starts steep and bends over, because the more current it takes the hotter its filament gets and the higher its resistance climbs, until at the documented stand-in lamp\'s rated 2.38 volts it reaches the resistor\'s 4.76 ohms, every reading being worked out by a circuit solver with the lamp\'s resistance set by the temperature at which its filament radiates away the power it takes in.',
		controls: [ 'segmented', 'slider' ],
		build( container, partEl, sliderEl ) {

			const P = palette(), BINS = 33, RESISTOR = LAMP.hot;
			const c = new Circuit( { nodes: 4, elements: 4 } ), top = c.node(), into = c.node();
			const supply = c.voltageSource( top, 0, 0 );
			c.resistor( top, into, 1e-4 ); // the ammeter
			const load = c.resistor( into, 0, RESISTOR );
			const measured = [ new Float32Array( BINS ).fill( - 1 ), new Float32Array( BINS ).fill( - 1 ) ], at = [ new Float32Array( BINS ), new Float32Array( BINS ) ];
			const box = { x: 0, y: 0, w: 0, h: 0 }, Y = 0.7;
			const frame = { across: [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ], [ 3, '3' ]], up: [[ 0, '0' ], [ 0.2, '0.2' ], [ 0.4, '0.4' ], [ 0.6, '0.6' ]], x: [ 0, VMAX ], y: [ 0, Y ], xName: 'voltage, volts', yName: 'current, amperes' };
			const voltText = reading( '{0} V', 2 ), ampText = reading( '{0} A', 3 ), ohmText = reading( 'R = V / I = {0} Ω', 2 );
			const state = { up: true, amps: 0 };

			/** Sets the supply and the part, solves the circuit and keeps the reading. */
			function measure( f ) {

				const v = f.params.volts, which = f.params.part;
				c.setValue( supply, v );
				c.setValue( load, which === 0 ? RESISTOR : lampOhms( v ) );
				c.step( 1e-3 );
				state.amps = c.current[ load ];
				const bin = Math.round( v / VMAX * ( BINS - 1 ) );
				measured[ which ][ bin ] = state.amps;
				at[ which ][ bin ] = v;

			}

			// the resistor has been measured already, every tenth of the range
			for ( let i = 0; i < BINS; i ++ ) {

				at[ 0 ][ i ] = VMAX * i / ( BINS - 1 );
				measured[ 0 ][ i ] = at[ 0 ][ i ] / RESISTOR;

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.78 : 1.9,
				animated: true,
				fixedStep: 1 / 60,
				label: 'A supply, an ammeter, a voltmeter and either a resistor or a lamp, with the readings plotted as current against voltage',
				params: { volts: 0, part: 1 },
				onParam( f ) {

					measure( f );

				},
				step( f, h ) {

					// sweep the voltage up and down, taking readings as it goes
					let v = f.params.volts + ( state.up ? 1 : - 1 ) * h * 0.45;
					if ( v >= VMAX ) {

						v = VMAX;
						state.up = false;

					} else if ( v <= 0 ) {

						v = 0;
						state.up = true;

					}

					f.set( 'volts', v );
					fig.voltSlider.set( v / VMAX, true );

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), v = f.params.volts, which = f.params.part, I = state.amps;

					// the circuit: the supply on the left, the ammeter along the top, the part on the right, the voltmeter across it
					const dw = wide ? f.width * 0.34 : f.width, dh = wide ? f.height : f.height * 0.4;
					const x0 = dw * 0.18, x1 = dw * 0.66, y0 = dh * 0.2, y1 = dh * 0.8, ym = ( y0 + y1 ) / 2, s = Math.min( dw, dh ) * 0.075;
					ctx.beginPath();
					ctx.moveTo( x0, ym - s * 0.5 );
					ctx.lineTo( x0, y0 );
					ctx.lineTo( x1, y0 );
					ctx.lineTo( x1, ym - s * 2.2 );
					ctx.moveTo( x1, ym + s * 2.2 );
					ctx.lineTo( x1, y1 );
					ctx.lineTo( x0, y1 );
					ctx.lineTo( x0, ym + s * 0.5 );
					ctx.lineWidth = 2.5;
					ctx.strokeStyle = P.ink;
					ctx.stroke();
					// the supply, a cell symbol, and its knob's voltage
					line( ctx, x0 - s * 1.2, ym - s * 0.5, x0 + s * 1.2, ym - s * 0.5, P.c3, 2.5 );
					line( ctx, x0 - s * 0.65, ym + s * 0.5, x0 + s * 0.65, ym + s * 0.5, P.c3, 5 );
					write( ctx, 'supply', x0 + s * 1.6, ym, P.muted, size * 0.85, 'left' );
					meter( ctx, ( x0 + x1 ) / 2, y0, s * 1.1, 'A', ampText( I ), P.text, size * 0.9, 'above' );
					// the part under test
					if ( which === 0 ) {

						ctx.beginPath();
						ctx.moveTo( x1, ym - s * 2.2 );
						for ( let i = 0; i < 6; i ++ ) ctx.lineTo( x1 + ( i % 2 === 0 ? s * 0.7 : - s * 0.7 ), ym - s * 2.2 + s * 4.4 * ( i + 0.5 ) / 6 );
						ctx.lineTo( x1, ym + s * 2.2 );
						ctx.lineWidth = 2.5;
						ctx.strokeStyle = P.c2;
						ctx.stroke();

					} else {

						line( ctx, x1, ym - s * 2.2, x1, ym - s * 1.4, P.ink, 2.5 );
						line( ctx, x1, ym + s * 1.4, x1, ym + s * 2.2, P.ink, 2.5 );
						lampSymbol( ctx, x1, ym, s * 1.4, '#FFD27A', smoothstep( 0.4, 2.4, v ) );

					}

					// the voltmeter across the part
					const xv = x1 + s * 3.4;
					line( ctx, x1, ym - s * 3, xv, ym - s * 3, P.ink, 1.5 );
					line( ctx, x1, ym + s * 3, xv, ym + s * 3, P.ink, 1.5 );
					line( ctx, xv, ym - s * 3, xv, ym + s * 3, P.ink, 1.5 );
					circle( ctx, x1, ym - s * 3, 2.5, P.ink );
					circle( ctx, x1, ym + s * 3, 2.5, P.ink );
					meter( ctx, xv, ym, s * 1.1, 'V', voltText( v ), P.c3, size * 0.9, 'right' );
					write( ctx, v > 0.02 ? ohmText( v / I ) : 'R = V / I', ( x0 + x1 ) / 2, y1 + size * 1.6, which === 0 ? P.c2 : P.c1, size );

					// the readings so far, current against voltage
					box.x = ( wide ? dw : 0 ) + size * 3.2;
					box.y = wide ? size * 2.2 : dh + size * 2.2;
					box.w = f.width - box.x - size * 1.4;
					box.h = f.height - box.y - size * 3.6 - ( wide ? 0 : 44 );
					axes( ctx, box, frame );
					for ( let k = 0; k < 2; k ++ ) {

						const color = k === 0 ? P.c2 : P.c1;
						for ( let i = 0; i < BINS; i ++ ) {

							const a = measured[ k ][ i ];
							if ( a < 0 ) continue;
							circle( ctx, box.x + box.w * at[ k ][ i ] / VMAX, box.y + box.h * ( 1 - Math.min( Y, a ) / Y ), k === which ? 4 : 3, k === which ? color : P.paper, color, 1.5 );

						}

					}

					const cx = box.x + box.w * v / VMAX, cy = box.y + box.h * ( 1 - Math.min( Y, I ) / Y );
					line( ctx, cx, box.y, cx, box.y + box.h, faded( P.ink, 0.25 ), 1 );
					circle( ctx, cx, cy, 7, null, which === 0 ? P.c2 : P.c1, 2.5 );
					write( ctx, 'resistor', box.x + box.w * 0.98, box.y + box.h * ( 1 - VMAX * 0.98 / RESISTOR / Y ) - size * 0.9, P.c2, size * 0.9, 'right' );
					write( ctx, 'lamp', box.x + box.w * 0.98, box.y + box.h * ( 1 - VMAX * 0.98 / lampOhms( VMAX * 0.98 ) / Y ) + size * 1.1, P.c1, size * 0.9, 'right' );

				}
			} );
			fig.segmented( partEl, 'part', [ 'Resistor', 'Lamp' ], { label: 'Part being measured' } );
			fig.voltSlider = fig.slider( sliderEl, 'volts', {
				label: 'Voltage from the supply',
				map: ( t ) => t * VMAX,
				unmap: ( v ) => v / VMAX,
				format: ( t ) => `${ ( t * VMAX ).toFixed( 2 ) } volts`,
				color: P.c3
			} );
			measure( fig );
			return fig;

		}
	},
	{
		id: 'ohm-heat',
		title: 'Where the heat goes',
		text: 'Every part the current crosses turns power into heat at a rate P = VI, which is I²R since V = IR, so with the same current through all of them the heat goes where the resistance is, and as the <span class="naz-c3">voltage</span> of the cells rises the <span class="naz-c1">filament</span> takes nearly all of it, one to two watts that make it glow, the cells\' own resistance warms them by up to a tenth of a watt, the copper <span class="naz-c4">strips</span> get a fraction of a thousandth and the aluminium <span class="naz-c3">barrel</span> only a few millionths, some three hundred thousand times less than the filament, so the scale below has to go up in steps of ten to show them all, the lamp being the documented stand-in with its filament the worked example, each fresh cell taken at its maker\'s 0.14 ohms, and the strips\' section and the barrel\'s bore assumed.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), torch = new TorchModel( { beam: 60 } ), s = stage( { euler: [ 0.16, - 0.22, 0 ], drag: false } ), middle = new Vector3( 0, 0, 0 );
			torch.cut( true );
			s.root.add( torch.root );
			const inside = 2 * cellResistance( 0 ), strips = ohms( CONDUCTORS.strip ) * ( 23 + 13 ) / 23, barrel = ohms( CONDUCTORS.barrel );
			const c = new Circuit( { nodes: 6, elements: 6 } ), n = [ 0, c.node(), c.node(), c.node(), c.node() ];
			const source = c.voltageSource( n[ 1 ], 0, 0 ), cells = c.resistor( n[ 1 ], n[ 2 ], inside ), copper = c.resistor( n[ 2 ], n[ 3 ], strips );
			const bulb = c.resistor( n[ 3 ], n[ 4 ], LAMP.cold ), tube = c.resistor( n[ 4 ], 0, barrel );
			const rows = [
				{ name: 'filament', element: bulb, color: P.c1, at: [ TORCH.filament, 1.5 ], text: quantity( 'W', 2 ) },
				{ name: 'inside the cells', element: cells, color: '#C9A227', at: [ 140, 0 ], text: quantity( 'W', 2 ) },
				{ name: 'copper strips', element: copper, color: P.c4, at: [ 70, 0 ], text: quantity( 'W', 2 ) },
				{ name: 'barrel', element: tube, color: P.c3, at: [ 185, - TORCH.barrel + 1 ], text: quantity( 'W', 2 ) }
			];
			const FROM = - 6, TO = 1; // the scale of power, 1 µW to 10 W, as powers of ten
			const scale = { across: [[ 1e-6, '1 µW' ], [ 1e-5, '' ], [ 1e-4, '' ], [ 1e-3, '1 mW' ], [ 1e-2, '' ], [ 0.1, '' ], [ 1, '1 W' ], [ 10, '10 W' ]], up: [], x: [ FROM, TO ], y: [ 0, 1 ], log: true };
			const cellsText = reading( 'cells {0} V, current {1} A', 2, 3 ), powerText = reading( 'P = V I = {0} V × {1} A = {2} W', 2, 3, 2 );
			const bar = { x: 0, y: 0, w: 0, h: 0 };

			/** Solves the loop for the cells' voltage, the lamp's resistance following its own voltage until both agree. */
			function solve( volts ) {

				c.setValue( source, volts );
				for ( let i = 0; i < 30; i ++ ) {

					c.step( 1e-3 );
					c.setValue( bulb, lampOhms( Math.max( 0, c.across[ bulb ] ) ) );

				}

				c.step( 1e-3 );

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.82 : 1.6,
				label: 'The torch cut open with the heat made in its filament, its cells, its copper strips and its barrel, and the same powers on a scale that rises in steps of ten',
				params: { volts: 3.2 },
				onParam( f ) {

					solve( f.params.volts );

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), lampV = c.across[ bulb ], I = c.current[ bulb ];
					torch.press( f.params.volts > 0.01 ? 1 : 0 ).light( Math.min( 1, Math.pow( Math.max( 0, lampV ) / LAMP.volts, 3.4 ) ) );

					// the torch, cut open
					const th = wide ? f.height * 0.5 : f.height * 0.3;
					_pane.width = f.width;
					_pane.height = th;
					s.frame( _pane, Math.max( 34, 146 * th / f.width ), middle );
					torch.update();
					f.renderScene( s.scene, s.camera, 0, 0, f.width, th );
					feather( ctx, f.width, th, { left: f.width * 0.05 } );
					for ( const r of rows ) {

						place( _pane, torch.root, s.camera, r.at[ 0 ] - TORCH.length / 2, r.at[ 1 ], 0, _at );
						circle( ctx, _at.x, _at.y, 4, r.color, P.paper, 1.5 );

					}

					// the heat in each part, on a scale that rises in steps of ten
					bar.x = wide ? size * 9.5 : size * 2;
					bar.w = f.width - bar.x - size * ( wide ? 6.5 : 2.4 );
					bar.y = th + size * ( wide ? 1.6 : 2.6 );
					bar.h = f.height - bar.y - size * ( wide ? 4.6 : 6.2 );
					axes( ctx, bar, scale );
					const rowH = bar.h / rows.length;
					for ( let k = 0; k < rows.length; k ++ ) {

						const r = rows[ k ], watts = Math.max( 0, c.power[ r.element ] ), y = bar.y + rowH * ( k + 0.5 );
						const end = bar.x + bar.w * Math.max( 0, Math.min( 1, ( Math.log10( Math.max( 1e-9, watts ) ) - FROM ) / ( TO - FROM ) ) );
						ctx.fillStyle = faded( r.color, 0.85 );
						ctx.fillRect( bar.x, y - rowH * 0.28, end - bar.x, rowH * 0.56 );
						if ( wide ) write( ctx, r.name, bar.x - size * 0.6, y, r.color === P.c3 ? P.c3 : r.color, size * 0.95, 'right' );
						else write( ctx, r.name, bar.x + size * 0.4, y - rowH * 0.28 - size * 0.55, r.color, size * 0.85, 'left' );
						write( ctx, r.text( watts ), Math.min( end + size * 0.5, bar.x + bar.w ), y, P.text, size * 0.95, 'left' );

					}

					write( ctx, powerText( lampV, I, lampV * I ), f.width / 2, f.height - size * 1, P.c1, size * ( wide ? 0.95 : 0.85 ) );
					write( ctx, cellsText( f.params.volts, I ), f.width / 2, f.height - size * 2.4, P.muted, size * 0.85 );

				}
			} );
			fig.slider( sliderEl, 'volts', {
				label: 'Voltage of the two cells together',
				map: ( t ) => t * VMAX,
				unmap: ( v ) => v / VMAX,
				format: ( t ) => `${ ( t * VMAX ).toFixed( 2 ) } volts`,
				color: P.c3
			} );
			solve( fig.params.volts );
			return fig;

		}
	}
];
