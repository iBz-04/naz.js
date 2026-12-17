// Inside the lamp: the flanged lamp opened and named, its coil seen closer and closer until the tungsten wire shows, the
// filament heating and glowing as the voltage across it rises, a lamp against a plain resistor, and the surge of current
// that flows for the first hundredths of a second after the switch is closed.
import { Color, Vector3 } from 'naz.js';
import { Figure, Projection, Section, circle, circuit, faded, feather, labelSize, line, palette, place, reading, recolor, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage, callout } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { LAMP, RESISTIVITY, SIGMA, resistivity, torchLamp } from './bulb.js';

const LIFT = 15; // how far the glass is lifted when the lamp is opened, mm

// --- the filament as a heated wire ------------------------------------------------------------

const ROOM = 293; // K
const RADIATES = LAMP.emissivity * SIGMA * LAMP.area; // W / K⁴: the wire radiates RADIATES ( T⁴ − ROOM⁴ )
const DENSITY = 19300, SPECIFIC_HEAT = 150; // tungsten, kg / m³ and J / ( kg K ), assumed
const CAPACITY = DENSITY * LAMP.volume * SPECIFIC_HEAT; // J / K, the heat that warms the whole wire by one kelvin

/**
 * The filament's resistance at a temperature: its resistance cold, scaled by how much tungsten's resistivity has grown.
 *
 * @param {number} T - Kelvin.
 * @return {number} Ω.
 */
const filamentResistance = ( T ) => LAMP.cold * resistivity( T ) / RESISTIVITY[ 0 ][ 1 ];

/**
 * The temperature at which the filament gives off by radiation exactly the power a voltage across it puts in.
 *
 * @param {number} volts
 * @return {number} Kelvin.
 */
function settled( volts ) {

	let low = ROOM, high = 3650;
	for ( let i = 0; i < 50; i ++ ) {

		const T = ( low + high ) / 2;
		if ( volts * volts / filamentResistance( T ) > RADIATES * ( T ** 4 - ROOM ** 4 ) ) low = T;
		else high = T;

	}

	return low;

}

// the settled filament for every voltage from 0 to 3 V, worked out once
const VMAX = 3, STEPS = 600, STEADY_T = new Float32Array( STEPS + 1 ), STEADY_I = new Float32Array( STEPS + 1 );
for ( let i = 0; i <= STEPS; i ++ ) {

	const v = VMAX * i / STEPS;
	STEADY_T[ i ] = settled( v );
	STEADY_I[ i ] = v / filamentResistance( STEADY_T[ i ] );

}

/** A value from one of the tables above at a voltage. */
function steady( table, volts ) {

	const u = Math.max( 0, Math.min( 1, volts / VMAX ) ) * STEPS, i = Math.min( STEPS - 1, Math.floor( u ) );
	return table[ i ] + ( table[ i + 1 ] - table[ i ] ) * ( u - i );

}

// --- the colour of hot tungsten -------------------------------------------------------------------

/** One lobe of a fit to the eye's colour matching functions. */
const lobe = ( l, mean, below, above ) => Math.exp( - 0.5 * ( ( l - mean ) / ( l < mean ? below : above ) ) ** 2 );

/**
 * The colour of a black body at a temperature as the eye sees it, and how bright it looks.
 *
 * @param {number} T - Kelvin.
 * @param {Array<number>} out - Receives linear red, green and blue scaled so that the largest is 1.
 * @return {number} Luminance, in arbitrary units.
 */
function blackBody( T, out ) {

	let X = 0, Y = 0, Z = 0;
	for ( let l = 380; l <= 780; l += 5 ) {

		const b = Math.pow( l * 1e-9, - 5 ) / Math.expm1( 1.4388e-2 / ( l * 1e-9 * T ) );
		X += b * ( 1.056 * lobe( l, 599.8, 37.9, 31.0 ) + 0.362 * lobe( l, 442.0, 16.0, 26.7 ) - 0.065 * lobe( l, 501.1, 20.4, 26.2 ) );
		Y += b * ( 0.821 * lobe( l, 568.8, 46.9, 40.5 ) + 0.286 * lobe( l, 530.9, 16.3, 31.1 ) );
		Z += b * ( 1.217 * lobe( l, 437.0, 11.8, 36.0 ) + 0.681 * lobe( l, 459.0, 26.0, 13.8 ) );

	}

	const r = Math.max( 0, 3.2406 * X - 1.5372 * Y - 0.4986 * Z ), g = Math.max( 0, - 0.9689 * X + 1.8758 * Y + 0.0415 * Z ), bl = Math.max( 0, 0.0557 * X - 0.2040 * Y + 1.0570 * Z );
	const top = Math.max( r, g, bl ) || 1;
	out[ 0 ] = r / top;
	out[ 1 ] = g / top;
	out[ 2 ] = bl / top;
	return Y;

}

// the look of the filament from cold to past its working temperature, every 10 K
const GLOW_FROM = 300, GLOW_TO = 3650, GLOW_STEP = 10, GLOWS = Math.round( ( GLOW_TO - GLOW_FROM ) / GLOW_STEP ) + 1;
const GLOW = { body: [], hex: [], bright: new Float32Array( GLOWS ) }; // the filament's colour, the colour of its light, and how strongly it glows, 0 to 1
{

	const rgb = [ 0, 0, 0 ], cold = new Color( '#7D7A76' ), lit = new Color(), white = new Color( 1, 1, 1 ), working = blackBody( LAMP.temperature, rgb );
	for ( let i = 0; i < GLOWS; i ++ ) {

		const T = GLOW_FROM + i * GLOW_STEP, luminance = blackBody( T, rgb );
		// the eye takes in brightness over a range of many millions, so the glow is shown on a scale of its logarithm
		const g = Math.pow( Math.max( 0, Math.min( 1, ( Math.log10( luminance / working ) + 8 ) / 8 ) ), 2 );
		lit.setRGB( rgb[ 0 ], rgb[ 1 ], rgb[ 2 ] ).lerp( white, 0.2 * smoothstep( 0.7, 1.1, g ) );
		GLOW.bright[ i ] = g;
		GLOW.hex.push( '#' + lit.getHexString() );
		lit.lerp( white, 0.5 * smoothstep( 0.5, 1.1, g ) ); // the wire itself, brightest of all, looks nearly white
		GLOW.body.push( cold.clone().lerp( lit, Math.min( 1, g * 1.8 ) ) );

	}

}

/** The entry of the glow tables nearest to a temperature. */
const glow = ( T ) => Math.max( 0, Math.min( GLOWS - 1, Math.round( ( T - GLOW_FROM ) / GLOW_STEP ) ) );

// --- drawing ---------------------------------------------------------------------------------------

const _pane = { width: 0, height: 0 }; // stands in for a figure when a camera is framed to part of one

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
 * @param {string} [o.xAt='right'] - Which end of the bottom axis its name is written under.
 */
function axes( ctx, b, o ) {

	const P = palette(), size = labelSize( 13 ), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 ), x = o.x, y = o.y;
	for ( let i = 0; i < o.across.length; i ++ ) {

		const v = o.across[ i ][ 0 ], px = b.x + b.w * ( v - x[ 0 ] ) / ( x[ 1 ] - x[ 0 ] );
		if ( v !== x[ 0 ] ) line( ctx, px, b.y, px, b.y + b.h, faint, 1 );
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
	const left = o.xAt === 'left';
	write( ctx, o.xName, left ? b.x : b.x + b.w, b.y + b.h + size * 2.25, P.muted, size, left ? 'left' : 'right' );
	write( ctx, o.yName, b.x, b.y - size * 0.9, P.muted, size, 'left' );

}

/**
 * The first `count` samples of a table, spread over `slots` places across a plot box, as a line.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {ArrayLike<number>} values
 * @param {number} count
 * @param {number} slots
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {number} min
 * @param {number} max
 * @param {string} color
 * @param {number} [width=2.5]
 */
function trace( ctx, values, count, slots, b, min, max, color, width = 2.5 ) {

	if ( count < 2 ) return;
	ctx.beginPath();
	for ( let i = 0; i < count; i ++ ) {

		const x = b.x + b.w * i / ( slots - 1 ), y = b.y + b.h - b.h * ( Math.min( max, values[ i ] ) - min ) / ( max - min );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

const AWAY = 10000; // px: a path is drawn this far off the figure so that only its blurred shadow lands on it

/**
 * Light round a glowing filament: the soft shadow of strokes along it, in the colour of its light, laid down before the
 * filament itself is drawn over it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} points - The filament as x, y pairs on the figure.
 * @param {number} count - How many pairs.
 * @param {string} color
 * @param {number} strength - 0 to 1.
 * @param {number} scale - How far the light spreads, px.
 * @param {number} ratio - Device pixels to a CSS pixel, since a shadow's blur and offset are counted in device pixels.
 */
function halo( ctx, points, count, color, strength, scale, ratio ) {

	if ( strength <= 0.01 ) return;
	ctx.save();
	ctx.strokeStyle = ctx.shadowColor = color;
	ctx.lineCap = ctx.lineJoin = 'round';
	ctx.shadowOffsetX = AWAY * ratio;
	ctx.beginPath();
	for ( let i = 0; i < count; i ++ ) i === 0 ? ctx.moveTo( points[ 0 ] - AWAY, points[ 1 ] ) : ctx.lineTo( points[ 2 * i ] - AWAY, points[ 2 * i + 1 ] );
	for ( let pass = 0; pass < 4; pass ++ ) {

		ctx.globalAlpha = Math.min( 1, strength * 1.2 );
		ctx.lineWidth = scale * ( pass === 0 ? 0.9 : pass === 1 ? 0.5 : pass === 2 ? 0.3 : 0.16 );
		ctx.shadowBlur = scale * ( pass === 0 ? 1.1 : pass === 1 ? 0.55 : pass === 2 ? 0.25 : 0.1 ) * ratio;
		ctx.stroke();

	}

	ctx.restore();

}

/**
 * A lamp as it is drawn in a circuit diagram, a circle with a cross, lit by its filament's glow.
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
	for ( let i = 8; i >= 1; i -- ) {

		ctx.globalAlpha = before * strength * 0.075;
		circle( ctx, x, y, r * ( 1 + i * 0.19 ), color );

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
 * A cell as it is drawn in a circuit diagram, standing upright: a long thin plate for its positive end above a short thick
 * one for its negative end, with a gap for the wire between.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y - Middle of the gap between the plates.
 * @param {number} size - Half the width of the long plate, px.
 * @param {string} color
 */
function cellSymbol( ctx, x, y, size, color ) {

	const g = Math.max( 3, size * 0.28 );
	line( ctx, x - size, y - g, x + size, y - g, color, 2.5 );
	line( ctx, x - size * 0.55, y + g, x + size * 0.55, y + g, color, 5 );

}

const _points = new Float32Array( 2 * 41 );
const _out = { x: 0, y: 0, z: 0, visible: false };

// the steps of the scale bar of the zooming figure, in millimetres, and their names
const SCALES = [ 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01 ], SCALE_NAMES = SCALES.map( ( s ) => `${ s } mm` );

// --- figures -----------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'lamp-open',
		title: 'The lamp opened',
		text: 'With its glass lifted off and its base cut in half, the lamp turns out to be a <span class="naz-c1">filament</span> of coiled tungsten held up by two <span class="naz-c3">lead-in wires</span> that a bead of glass keeps apart, one of them running down the middle of the base to the contact at its tip and the other joined to the metal shell and its flange, so that current comes in at the tip, crosses the filament and leaves through the flange, while the route of the wires inside the base is drawn as an assumption and the proportions of the whole are read from a photograph of a flanged torch lamp scaled to the published size of the documented stand-in lamp.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 0.42, 0 ] } ), lamp = torchLamp( { filament: P.c1, leads: P.c3 } ), middle = lamp.centre.clone();
			const section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 20 } );
			section.add( lamp.base, { angle: 45, spacing: 0.7 } ).add( lamp.insulator, { angle: - 45, spacing: 0.7 } ).add( lamp.contact, { angle: 45, spacing: 0.5 } );
			s.root.add( lamp.root );
			const keep = keeper( lamp.root, middle );
			lamp.glass.position.y = LIFT;
			const apart = keeper( lamp.root, new Vector3( 0, lamp.centre.y + LIFT / 2, 0 ) );
			const names = columns( [
				[ 'glass', lamp.glass, - 4.9, 8.6, 0 ], [ 'filament', lamp.filament, - 0.2, 6.82, 0, P.c1 ], [ 'lead-in wires', lamp.leads, 1.2, 2.6, 0, P.c3 ],
				[ 'glass bead', lamp.bead, - 1.9, 0.8, 0 ], [ 'flange', lamp.base, 6.3, - 0.2, - 1.2 ], [ 'shell', lamp.base, 4.5, - 7, - 0.6 ],
				[ 'insulator', lamp.insulator, - 2.4, - 15, 0 ], [ 'contact', lamp.contact, - 1.0, - 17.4, 0 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.1 ),
				control: s.control,
				label: 'A flanged torch lamp with its glass lifted off and its base cut in half, its parts named',
				params: { t: 0.8 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					lamp.glass.position.y = LIFT * t;
					section.local.constant = 20 * ( 1 - smoothstep( 0.2, 0.8, f.params.t ) );
					middle.set( 0, lamp.centre.y + LIFT / 2 * t, 0 );
					s.frame( f, keep( f, 0, apart, t ), middle );
					section.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.3, 0.7, f.params.t ) );

				}
			} );
			fig.slider( sliderEl, 't', { label: 'How far the lamp is opened', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'lamp-coil',
		title: 'The coil, closer',
		text: `Coming closer, the <span class="naz-c1">filament</span> turns out to be one long tungsten wire wound into a coil of ${ LAMP.turns } turns about a quarter of a millimetre across, and closer still the wire itself appears, which for the stand-in lamp's rating would be about ${ LAMP.wire.toFixed( 3 ) } millimetres thick and ${ LAMP.wireLength.toFixed( 1 ) } millimetres long if it ran at an assumed ${ LAMP.temperature } kelvin and radiated with an assumed emissivity of ${ LAMP.emissivity }, so these are a worked example and not measurements of a real lamp, while the number of turns is counted on a photograph.`,
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.5, 0 ] } ), lamp = torchLamp( { filament: P.c1, leads: P.c3 } ), coil = lamp.coil;
			s.root.add( lamp.root );
			const whole = lamp.centre.clone(), keep = keeper( lamp.root, whole );
			const close = new Vector3( coil.crest.x, coil.apex.y + 0.03, 0 ), middle = new Vector3(), deep = 0.22;
			const top = new Vector3( coil.crest.x, coil.crest.y + LAMP.wire / 2, 0 ), side = new Vector3().fromArray( coil.line, 3 * 30 );
			const turns = `coil of ${ LAMP.turns } turns`, thick = `wire ${ LAMP.wire.toFixed( 3 ) } mm thick`;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The torch lamp seen closer and closer, from the whole lamp to its coiled filament and the tungsten wire it is wound from',
				params: { zoom: 0 },
				draw( f, ctx ) {

					const z = f.params.zoom, far = keep( f, 0 ), half = far * Math.pow( deep / far, z ), w = ( far - half ) / ( far - deep );
					middle.lerpVectors( whole, close, w );
					s.frame( f, half, middle );
					f.renderScene( s.scene, s.camera );

					// names that come and go with the distance
					const lx = Math.min( f.width * 0.78, f.width - labelSize( 16 ) * 9 );
					place( f, lamp.filament, s.camera, coil.apex.x, coil.apex.y + coil.radius, 0, _out );
					callout( ctx, 'filament', _out.x, _out.y, lx, _out.y - f.height * 0.12, P.c1, 1 - smoothstep( 0.18, 0.3, z ) );
					place( f, lamp.filament, s.camera, side.x, side.y, side.z, _out );
					callout( ctx, turns, _out.x, _out.y, lx, Math.min( f.height * 0.8, _out.y + f.height * 0.16 ), P.c1, smoothstep( 0.38, 0.48, z ) - smoothstep( 0.66, 0.74, z ) );
					place( f, lamp.filament, s.camera, top.x, top.y, top.z, _out );
					const onLeft = _out.x > f.width * 0.55;
					callout( ctx, thick, _out.x, _out.y, _out.x + ( onLeft ? - 1 : 1 ) * f.width * 0.06, f.height * 0.1, P.c1, smoothstep( 0.84, 0.95, z ) );

					// a scale bar about a fifth of the figure wide
					const perMillimetre = f.height / ( 2 * half ), size = labelSize( 14 );
					let k = 0;
					while ( k < SCALES.length - 1 && SCALES[ k ] * perMillimetre > f.width * 0.22 ) k ++;
					const length = SCALES[ k ] * perMillimetre, x0 = size, y0 = f.height - size * 1.2;
					line( ctx, x0, y0, x0 + length, y0, P.ink, 2 );
					line( ctx, x0, y0 - 4, x0, y0 + 4, P.ink, 1.5 );
					line( ctx, x0 + length, y0 - 4, x0 + length, y0 + 4, P.ink, 1.5 );
					write( ctx, SCALE_NAMES[ k ], x0 + length + 8, y0, P.text, size, 'left' );

				}
			} );
			fig.slider( sliderEl, 'zoom', { label: 'How close the view is', color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'lamp-heat',
		title: 'Heating the filament',
		text: `Raise the <span class="naz-c3">voltage</span> across the filament and more current flows, putting in more power, until the wire settles at the temperature where it radiates heat away as fast as the current brings it, and since tungsten's <span class="naz-c1">resistance</span> climbs with temperature as the measurements plotted here show, that temperature can be read from the resistance, taking the glow from a dull red below half a volt through orange to a yellow-white at the stand-in lamp's rated ${ LAMP.volts } volts, while the light grows as the voltage to the power 3.4, the wire being the worked example of the last figure and losing heat only by radiation, with an assumed emissivity of ${ LAMP.emissivity } and nothing lost through its leads or the gas around it.`,
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.12, - 0.3, 0 ], drag: false } ), lamp = torchLamp(), view = new Projection();
			lamp.glass.visible = lamp.base.visible = lamp.insulator.visible = lamp.contact.visible = false;
			s.root.add( lamp.root );
			const centre = new Vector3( 0, 4.5, 0 ), box = { x: 0, y: 0, w: 0, h: 0 }, quantities = new Float64Array( 6 );
			const across = [[ 0, '0' ], [ 1000, '1000' ], [ 2000, '2000' ], [ 3000, '3000' ]], up = [[ 0, '0' ], [ 2, '2' ], [ 4, '4' ], [ 6, '6' ], [ 8, '8' ]];
			const frame = { across, up, x: [ 0, 3600 ], y: [ 0, 8 ], xName: 'temperature, kelvin', yName: 'filament resistance, ohms' };
			const curve = new Float32Array( 121 ), warm = { x: 0, y: 0, w: 0, h: 0 };
			for ( let i = 0; i <= 120; i ++ ) curve[ i ] = filamentResistance( ROOM + ( 3600 - ROOM ) * i / 120 );
			const names = [ 'voltage', 'current', 'resistance', 'power', 'temperature', 'light' ];
			const values = [ reading( '{0} V', 2 ), reading( '{0} A', 3 ), reading( '{0} Ω', 2 ), reading( '{0} W', 2 ), reading( '{0} K', 0 ), reading( '{0} lm', 1 ) ], dim = reading( '{0} lm', 2 );
			const colours = [ P.c3, P.text, P.c1, P.text, P.text, P.text ];
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.75,
				label: 'A filament glowing more brightly as the voltage across it rises, beside its resistance against temperature and readings of current, power, temperature and light',
				params: { volts: LAMP.volts },
				draw( f, ctx ) {

					const v = f.params.volts, T = steady( STEADY_T, v ), I = steady( STEADY_I, v ), r = v > 1e-4 ? v / I : LAMP.cold, k = glow( T ), g = GLOW.bright[ k ];
					const wide = f.width >= 560, size = labelSize( 15 );
					// where the filament, the plot and the readings go
					const px = 0, py = 0, pw = wide ? f.width * 0.4 : f.width, ph = wide ? f.height : f.height * 0.42;
					box.x = wide ? pw + size * 3.2 : size * 3.2;
					box.y = wide ? size * 2.4 : ph + size * 1.6;
					box.w = f.width - box.x - size * 1.2;
					box.h = wide ? f.height * 0.52 : f.height * 0.27;

					// the filament, its glow laid down first so that the wire is drawn over it
					_pane.width = pw;
					_pane.height = ph;
					s.frame( _pane, Math.max( 3.45, 2.5 * ph / pw ), centre );
					view.set( _pane, lamp.root, s.camera );
					for ( let i = 0; i < 41; i ++ ) {

						_points[ 2 * i ] = px + view.x( lamp.coil.line[ 3 * i ], lamp.coil.line[ 3 * i + 1 ], lamp.coil.line[ 3 * i + 2 ] );
						_points[ 2 * i + 1 ] = py + view.y( lamp.coil.line[ 3 * i ], lamp.coil.line[ 3 * i + 1 ], lamp.coil.line[ 3 * i + 2 ] );

					}

					halo( ctx, _points, 41, GLOW.hex[ k ], g, view.scale * 1.6, f.pixelRatio );
					recolor( lamp.filament, GLOW.body[ k ], 0.55 + 0.2 * g ); // a glowing wire loses its dark outline
					f.renderScene( s.scene, s.camera, px, py, pw, ph );
					feather( ctx, pw, ph, { bottom: ph * 0.18, x: px, y: py } );

					// resistance against temperature: the measured points, the curve through them, and where the filament is
					axes( ctx, box, frame );
					warm.x = box.x + box.w * ROOM / 3600;
					warm.w = box.w * ( 3600 - ROOM ) / 3600;
					warm.y = box.y;
					warm.h = box.h;
					trace( ctx, curve, 121, 121, warm, 0, 8, P.c1, 2 );
					for ( let i = 0; i < RESISTIVITY.length; i ++ ) circle( ctx, box.x + box.w * RESISTIVITY[ i ][ 0 ] / 3600, box.y + box.h * ( 1 - LAMP.cold * RESISTIVITY[ i ][ 1 ] / RESISTIVITY[ 0 ][ 1 ] / 8 ), 3.2, P.paper, P.c1, 1.5 );
					const cx = box.x + box.w * T / 3600, cy = box.y + box.h * ( 1 - r / 8 );
					line( ctx, cx, cy, cx, box.y + box.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, cx, cy, 6.5, GLOW.hex[ k ], P.ink, 1.5 );

					// the readings
					const rows = 2, cols = 3, top = wide ? box.y + box.h + size * 3.6 : box.y + box.h + size * 3.4, cw = ( wide ? f.width - pw : f.width ) / cols, left = wide ? pw : 0;
					quantities[ 0 ] = v;
					quantities[ 1 ] = I;
					quantities[ 2 ] = r;
					quantities[ 3 ] = v * I;
					quantities[ 4 ] = T;
					quantities[ 5 ] = LAMP.lumens * Math.pow( v / LAMP.volts, 3.4 ); // light goes as the voltage to the power 3.4
					for ( let i = 0; i < rows * cols; i ++ ) {

						const x = left + cw * ( i % cols + 0.5 ), y = top + Math.floor( i / cols ) * size * 3.1;
						write( ctx, names[ i ], x, y, P.muted, size * 0.9 );
						write( ctx, ( i === 5 && quantities[ i ] < 1 ? dim : values[ i ] )( quantities[ i ] ), x, y + size * 1.25, colours[ i ], size * 1.15 );

					}

				}
			} );
			fig.slider( sliderEl, 'volts', {
				label: 'Voltage across the filament',
				map: ( t ) => t * VMAX,
				unmap: ( v ) => v / VMAX,
				format: ( t ) => `${ ( t * VMAX ).toFixed( 2 ) } volts`,
				color: P.c3
			} );
			return fig;

		}
	},
	{
		id: 'lamp-vi',
		title: 'A lamp is not a resistor',
		text: `A plain <span class="naz-c2">resistor</span> of ${ LAMP.hot.toFixed( 2 ) } ohms passes a current in proportion to the voltage across it, which draws a straight line, but the <span class="naz-c1">lamp</span> has that resistance only when it is hot, so it starts out with the steep slope of its cold resistance of about ${ LAMP.cold.toFixed( 2 ) } ohms and bends over as it warms, crossing the resistor's line at its rated ${ LAMP.volts } volts and ${ LAMP.amps } amperes, which is the point the resistor was chosen to match.`,
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), box = { x: 0, y: 0, w: 0, h: 0 }, Y = 0.7;
			const across = [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ], [ 3, '3' ]], up = [[ 0, '0' ], [ 0.2, '0.2' ], [ 0.4, '0.4' ], [ 0.6, '0.6' ]];
			const frame = { across, up, x: [ 0, VMAX ], y: [ 0, Y ], xName: 'voltage, volts', yName: 'current, amperes' }, dash = [ 5, 5 ];
			const lampCurve = new Float32Array( 151 ), plain = new Float32Array( 151 );
			for ( let i = 0; i <= 150; i ++ ) {

				lampCurve[ i ] = steady( STEADY_I, VMAX * i / 150 );
				plain[ i ] = VMAX * i / 150 / LAMP.hot;

			}

			const lampText = reading( 'lamp {0} A, {1} Ω', 3, 2 ), plainText = reading( 'resistor {0} A', 3 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 1.05 : 1.75,
				label: 'Current against voltage for a resistor, a straight line, and for the lamp, a curve that bends over as the filament heats',
				params: { volts: 1 },
				draw( f, ctx ) {

					const size = labelSize( 15 ), v = f.params.volts;
					box.x = size * 3.4;
					box.y = size * 2.2;
					box.w = f.width - box.x - size * 1.4;
					box.h = f.height - box.y - size * 3.6;
					axes( ctx, box, frame );

					// the cold filament's slope, which the lamp's curve starts along
					const coldV = Y * LAMP.cold;
					line( ctx, box.x, box.y + box.h, box.x + box.w * coldV / VMAX, box.y, faded( P.c1, 0.55 ), 1.5, dash );
					write( ctx, 'cold filament', box.x + box.w * coldV / VMAX + 6, box.y + size * 0.6, P.c1, size * 0.9, 'left' );
					trace( ctx, plain, 151, 151, box, 0, Y, P.c2, 2.5 );
					trace( ctx, lampCurve, 151, 151, box, 0, Y, P.c1, 2.5 );

					// where each is at the chosen voltage
					const I = steady( STEADY_I, v ), k = glow( steady( STEADY_T, v ) ), x = box.x + box.w * v / VMAX, yl = box.y + box.h * ( 1 - I / Y ), yr = box.y + box.h * ( 1 - v / LAMP.hot / Y );
					line( ctx, x, box.y, x, box.y + box.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, x, yr, 5.5, P.c2, P.ink, 1.2 );
					circle( ctx, x, yl, 6.5, GLOW.hex[ k ], P.ink, 1.5 );
					// the readings in the empty corner under both lines
					const ax = box.x + box.w - size * 0.4, ay = box.y + box.h - size * 1.1;
					write( ctx, lampText( I, v > 1e-3 ? v / I : LAMP.cold ), ax, ay - size * 1.45, P.c1, size, 'right' );
					write( ctx, plainText( v / LAMP.hot ), ax, ay, P.c2, size, 'right' );

				}
			} );
			fig.slider( sliderEl, 'volts', {
				label: 'Voltage',
				map: ( t ) => t * VMAX,
				unmap: ( v ) => v / VMAX,
				format: ( t ) => `${ ( t * VMAX ).toFixed( 2 ) } volts`,
				color: P.c3
			} );
			return fig;

		}
	},
	{
		id: 'lamp-surge',
		title: 'The surge at switch-on',
		text: 'When the switch closes the filament is still cold, at about a fifteenth of its working resistance, so for the first hundredths of a second the <span class="naz-c2">current</span> is held back mostly by the two cells\' own resistance and leaps to several amperes, then falls to about half an ampere as the wire heats and its <span class="naz-c1">resistance</span> climbs, all of it slowed down forty times here and worked out step by step in a circuit model whose lamp resistance follows the wire\'s temperature, which rises with the heat the current puts in and falls with the heat it radiates, the wire being treated as one temperature throughout, with tungsten\'s density and heat capacity taken as assumed handbook values and no heat lost through the leads or the gas, and each cell taken as 1.5 volts behind its own resistance, which the slider sets within the maker\'s range for a fresh cell.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), E = 1.5, SLOW = 40, SPAN = 0.15, SLOTS = 301;
			const c = new Circuit( { nodes: 8, elements: 8 } ), n = [ 0, c.node(), c.node(), c.node(), c.node(), c.node() ];
			c.voltageSource( n[ 1 ], 0, E );
			const inner = [ c.resistor( n[ 1 ], n[ 2 ], 0.15 ) ];
			c.voltageSource( n[ 3 ], n[ 2 ], E );
			inner.push( c.resistor( n[ 3 ], n[ 4 ], 0.15 ) );
			const sw = c.switch( n[ 4 ], n[ 5 ], false ), bulb = c.resistor( n[ 5 ], 0, LAMP.cold );
			const amps = new Float32Array( SLOTS ), ohms = new Float32Array( SLOTS ), loop = new Float32Array( 10 ), plots = [ { x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 } ];
			const across = [[ 0, '0' ], [ 0.05, '50' ], [ 0.1, '100' ], [ 0.15, '150' ]], upA = [[ 0, '0' ], [ 2, '2' ], [ 4, '4' ]], upR = [[ 0, '0' ], [ 3, '3' ], [ 6, '6' ]];
			const frames = [
				{ across, up: upA, x: [ 0, SPAN ], y: [ 0, 5 ], xName: '', yName: 'current, amperes' },
				{ across, up: upR, x: [ 0, SPAN ], y: [ 0, 6 ], xName: 'milliseconds after switch-on, slowed down forty times', xAt: 'left', yName: 'lamp resistance, ohms' }
			];
			const ampsText = reading( '{0} A', 2 ), ohmsText = reading( '{0} Ω', 2 ), kelvinText = reading( '{0} K', 0 ), peakText = reading( 'peak {0} A', 1 );
			const state = { T: ROOM, t: 0, peak: 0, count: 0, wait: 0, flow: 0 };

			function restart() {

				c.reset();
				c.setSwitch( sw, false );
				state.T = ROOM;
				state.t = 0;
				state.peak = 0;
				state.count = 0;
				state.wait = 0.6; // a moment with the switch open before each run
				amps.fill( 0 );
				ohms.fill( 0 );

			}

			restart();
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.8 : 1.75,
				animated: true,
				resettable: true,
				fixedStep: 1 / 480,
				label: 'Two cells, a switch and a lamp, and the current and the lamp resistance plotted against time after the switch closes',
				params: { r: 0.15 },
				onParam( f, key, value ) {

					for ( const e of inner ) c.setValue( e, value );
					restart();

				},
				reset: restart,
				step( f, h ) {

					if ( state.wait > 0 ) {

						state.wait -= h;
						if ( c.closed( sw ) ) state.flow += h * c.current[ bulb ];
						if ( state.wait <= 0 && state.t >= SPAN ) restart(); // the run is over and has been looked at: go again
						else if ( state.wait <= 0 ) c.setSwitch( sw, true );
						return;

					}

					// the lamp's resistance follows the wire's temperature, and the current it lets through heats the wire
					const dt = h / SLOW, R = filamentResistance( state.T );
					c.setValue( bulb, R );
					c.step( dt );
					const I = c.current[ bulb ];
					state.T = Math.min( 3600, state.T + dt * ( I * I * R - RADIATES * ( state.T ** 4 - ROOM ** 4 ) ) / CAPACITY );
					state.t += dt;
					state.peak = Math.max( state.peak, I );
					state.flow += h * I;
					const slot = Math.min( SLOTS - 1, Math.floor( state.t / SPAN * ( SLOTS - 1 ) ) );
					for ( let i = state.count; i <= slot; i ++ ) {

						amps[ i ] = I;
						ohms[ i ] = R;

					}

					state.count = slot + 1;
					if ( state.t >= SPAN ) state.wait = 2.5;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), on = c.closed( sw ) && state.t > 0, I = on ? c.current[ bulb ] : 0, k = glow( state.T );

					// the circuit: the two cells up the left, the switch along the top, the lamp down the right
					const dw = wide ? f.width * 0.36 : f.width, dh = wide ? f.height : f.height * 0.4;
					const x0 = dw * 0.2, x1 = dw * 0.8, y0 = dh * 0.2, y1 = dh * 0.84, xm = ( x0 + x1 ) / 2, ym = ( y0 + y1 ) / 2, s = Math.min( dw, dh ) * 0.07;
					loop[ 0 ] = x0; loop[ 1 ] = y1; loop[ 2 ] = x0; loop[ 3 ] = y0; loop[ 4 ] = x1; loop[ 5 ] = y0;
					loop[ 6 ] = x1; loop[ 7 ] = y1; loop[ 8 ] = x0; loop[ 9 ] = y1;
					circuit.wire( ctx, loop, P.ink, 2.5 );
					// gaps in the wire where the cells, the switch and the lamp are
					ctx.fillStyle = P.paper;
					ctx.fillRect( x0 - s * 1.4, y0 + ( y1 - y0 ) * 0.25 - s, s * 2.8, s * 2 );
					ctx.fillRect( x0 - s * 1.4, y0 + ( y1 - y0 ) * 0.62 - s, s * 2.8, s * 2 );
					ctx.fillRect( xm - s * 1.6, y0 - s * 1.5, s * 3.2, s * 3 );
					cellSymbol( ctx, x0, y0 + ( y1 - y0 ) * 0.25, s * 1.2, P.ink );
					cellSymbol( ctx, x0, y0 + ( y1 - y0 ) * 0.62, s * 1.2, P.ink );
					const lift = c.closed( sw ) ? 0 : s * 1.4;
					line( ctx, xm - s * 1.5, y0, xm + s * 1.5, y0 - lift, P.ink, 3 );
					circle( ctx, xm - s * 1.5, y0, 4, P.paper, P.ink, 2 );
					circle( ctx, xm + s * 1.5, y0, 4, P.paper, P.ink, 2 );
					if ( on ) circuit.charge( ctx, loop, state.flow * 40, P.c2, { gap: 22, radius: 3.2 } );
					lampSymbol( ctx, x1, ym, s * 1.6, GLOW.hex[ k ], GLOW.bright[ k ] );
					write( ctx, 'two cells', x0 + s * 2, y0 + ( y1 - y0 ) * 0.435, P.muted, size * 0.9, 'left' );
					write( ctx, 'switch', xm, y0 - s * 2.2, P.muted, size * 0.9 );
					write( ctx, 'lamp', x1 + s * 2.3, ym, P.muted, size * 0.9, 'left' );

					// current, then the lamp's resistance, against time
					for ( let i = 0; i < 2; i ++ ) {

						const b = plots[ i ];
						b.x = ( wide ? dw : 0 ) + size * 3;
						b.w = f.width - b.x - ( wide ? 56 : size * 1.5 ); // clear of the reset button
						const top = wide ? size * 2 : dh + size * 1.4, room = f.height - top - size * 2.6 - ( wide ? 0 : 44 );
						b.h = ( room - size * 3.4 ) / 2;
						b.y = top + i * ( b.h + size * 3.4 );

					}

					axes( ctx, plots[ 0 ], frames[ 0 ] );
					axes( ctx, plots[ 1 ], frames[ 1 ] );
					trace( ctx, amps, state.count, SLOTS, plots[ 0 ], 0, 5, P.c2, 2.5 );
					trace( ctx, ohms, state.count, SLOTS, plots[ 1 ], 0, 6, P.c1, 2.5 );
					if ( state.count > 1 ) {

						const b = plots[ 0 ], py = b.y + b.h * ( 1 - state.peak / 5 );
						write( ctx, peakText( state.peak ), b.x + size * 0.6, py, P.c2, size, 'left' );

					}

					// the readings, at the end of the lines
					if ( state.count > 1 ) {

						const i = state.count - 1, b0 = plots[ 0 ], b1 = plots[ 1 ], x = b0.x + b0.w * i / ( SLOTS - 1 );
						circle( ctx, x, b0.y + b0.h * ( 1 - Math.min( 5, amps[ i ] ) / 5 ), 4.5, P.c2 );
						circle( ctx, x, b1.y + b1.h * ( 1 - ohms[ i ] / 6 ), 4.5, P.c1 );
						const right = x < b0.x + b0.w * 0.7, ax = x + ( right ? 10 : - 10 ), align = right ? 'left' : 'right';
						write( ctx, ampsText( I ), ax, b0.y + b0.h * ( 1 - Math.min( 5, amps[ i ] ) / 5 ) - size * 0.9, P.c2, size, align );
						write( ctx, ohmsText( ohms[ i ] ), ax, b1.y + b1.h * ( 1 - ohms[ i ] / 6 ) - size * 0.9, P.c1, size, align );
						write( ctx, kelvinText( state.T ), ax, b1.y + b1.h * ( 1 - ohms[ i ] / 6 ) + size * 0.9, P.muted, size * 0.9, align );

					}

				}
			} );
			fig.slider( sliderEl, 'r', {
				label: 'Resistance inside each cell',
				map: ( t ) => 0.15 + 0.15 * t,
				unmap: ( r ) => ( r - 0.15 ) / 0.15,
				format: ( t ) => `${ ( 0.15 + 0.15 * t ).toFixed( 2 ) } ohms in each cell`,
				color: P.c2
			} );
			return fig;

		}
	}
];
