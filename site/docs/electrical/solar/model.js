// The Canadian Solar CS6K-300MS, a 300-watt panel of sixty monocrystalline cells, as one object that every chapter of the
// solar article starts from, together with the single-diode model fitted to the maker's own curves.
//
// The outside is built from the maker's dimensioned drawing: the overall size, the frame's section, the mounting slots, the
// grounding holes, the junction box's outline and where its cables leave. The maker publishes nothing about the laminate's
// layers, the cells' spacing, the ribbons or the inside of the junction box, so those sizes are marked below as assumed, and
// the cell itself is a documented industrial five-busbar cell of the same kind.
//
// Millimetres. The panel's length runs along X with the end that carries the junction box (the top end) towards +X, its
// width along Z, and its front, the glass, faces +Y. The origin is in the middle of the panel in X and Z, on the plane of the
// frame's rear face, so the front of the frame is at y = 35. Seen from the back with the top end up, +Z is on the left, which
// is the side of the (−) cable.
import { BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Object3D, ShapeUtils, Vector2, Vector3, Vector4 } from 'naz.js';
import { HeadlightMaterial, Section, electronics, getStage, inkedInstances, inkedMesh, parts, sculpt } from 'naz.js/explain';

const DEG = Math.PI / 180;

// --- facts ---------------------------------------------------------------------------------------------------------------

/**
 * Sizes of the panel in millimetres, each with where it comes from. "Drawing" values are printed on the maker's datasheet;
 * "measured" ones are read off the datasheet's drawing, which is to scale, with the error given; "standard" ones come from
 * the cell's documented stand-in or from the wafer standard of its time; "assumed" ones have no published value.
 */
export const CS6K = {
	length: 1650, // drawing
	width: 992, // drawing
	depth: 35, // frame depth, drawing
	mass: 18.2, // kg, drawing
	glass: 3.2, // tempered front glass, drawing
	eva: 0.45, // each encapsulant sheet, assumed (the common sheet thickness; not published for this panel)
	backsheet: 0.3, // polymer backsheet, assumed (not published)
	sealant: 0.2, // silicone between the laminate and the frame's groove, above and below, assumed
	frame: {
		lip: 11, // front lip over the glass, drawing (section A-A)
		inner: 9, // the hollow wall under the groove, from the outer face, drawing (section A-A)
		flange: 35, // back flange, from the outer face, drawing (section A-A)
		wall: 1.5, // thickness of the aluminium walls, assumed (not printed)
		round: 1.5, // radius of the rounded outer corner, assumed (drawn without a value)
		inset: 2.0 // from the frame's outer face to the edge of the glass, assumed (wall plus sealant)
	},
	slot: { along: 14, across: 9, apart: 944, inner: 990, outer: 1155, from: 24 }, // drawing; that the 14 mm runs along the side is assumed
	ground: { diameter: 5, from: 180, at: 22 }, // drawing; how far in from the frame's outer face, `at`, assumed (middle of the flange)
	cell: {
		side: 156.75, // the M2 wafer, the 6-inch mono size of 2018; standard, assumed for this panel
		chamfer: 8.5, // legs of each cut corner, from the 210 mm wafer circle; derived
		wafer: 0.18, // wafer thickness, assumed (typical of 2016 to 2019)
		rear: 0.02, // the screen-printed aluminium on the back, assumed
		gap: 2.5, // between cells, assumed (2 to 3 mm by the arithmetic of the visible area)
		busbars: 5, // drawing
		busbar: 0.5, // busbar width, standard (the documented 5-busbar cell)
		pitch: 31.35, // between busbars, derived for a symmetric layout
		print: 0.02, // height of the printed busbars, assumed
		finger: { width: 0.046, height: 0.015, pitch: 1.5 } // width standard (the documented cell); height and pitch assumed
	},
	ribbon: { width: 1, thickness: 0.2 }, // tinned copper on each busbar, assumed
	bus: { width: 5, thickness: 0.3, tap: 0.2 }, // the cross ribbons at the ends and the ends that run to the box, assumed
	box: {
		along: 87, // drawing, measured ±5
		across: 172, // drawing, measured ±5
		fromTop: 54, // far edge from the top end, measured ±5
		height: 20, // assumed (not printed)
		lid: 6, // lid thickness, assumed
		wall: 2, // assumed
		corner: 5, // assumed
		rails: [ 60, 20, - 20, - 60 ], // where the four terminal rails sit across the box, assumed; each pair is bridged by one diode
		rail: { width: 6, thickness: 1, from: 8, to: 78 } // assumed
	},
	diode: { length: 8.85, diameter: 8.85, lead: 1.26 }, // the documented stand-in, 15SQ045 in an R-6 body: 8.6 to 9.1 mm, leads 1.2 to 1.32
	cable: { apart: 110, length: 1000, diameter: 6 }, // apart and length drawing (measured ±5 and printed); diameter assumed for 4 mm²
	connector: { length: 62, diameter: 16 }, // T4 series, outline assumed (not printed)
	label: { along: 97, across: 82, thickness: 0.15 } // size measured ±5; its place near the top right corner seen from behind assumed
};

const F = CS6K.frame, C = CS6K.cell, B = CS6K.box;
const HALF_L = CS6K.length / 2, HALF_W = CS6K.width / 2;

/** Heights through the panel, mm above the frame's rear face, from the front to the back. */
export const LEVELS = ( () => {

	const lip = CS6K.depth - F.wall, glassTop = lip - CS6K.sealant, glassBottom = glassTop - CS6K.glass;
	const cellTop = glassBottom - CS6K.eva, cellBottom = cellTop - C.wafer, evaBottom = cellBottom - CS6K.eva, rear = evaBottom - CS6K.backsheet;
	return { front: CS6K.depth, lip, glassTop, glassBottom, cellTop, cellBottom, evaBottom, rear, groove: rear - CS6K.sealant, boxBottom: rear - B.height };

} )();

const L = LEVELS;

/** Distance between the centres of neighbouring cells, mm. */
export const PITCH = C.side + C.gap;

/**
 * The sixty cells in the order the current passes through them, from the (−) end of the string to the (+) end. The string
 * runs down column 0 (the one at +Z) from the top end, back up column 1, and so on, and each pair of columns, twenty cells,
 * is one block with its own bypass diode. Each entry gives its column (0 to 5, from +Z), its row (0 at the top end), its
 * block, the centre of its front face in model coordinates, and `along`, +1 or −1, the direction along X in which the
 * current leaves it.
 *
 * @type {Array<{index: number, column: number, row: number, block: number, x: number, z: number, along: number}>}
 */
export const STRING = [];
for ( let i = 0; i < 60; i ++ ) {

	const column = Math.floor( i / 10 ), j = i % 10, down = column % 2 === 0, row = down ? j : 9 - j;
	STRING.push( { index: i, column, row, block: Math.floor( column / 2 ), x: ( 4.5 - row ) * PITCH, z: ( 2.5 - column ) * PITCH, along: down ? - 1 : 1 } );

}

/**
 * The three blocks of twenty cells and the bypass diode across each. Diode d joins rail d (the block's (−) end, its anode)
 * to rail d + 1 (its (+) end, the cathode), so it conducts only when its block is driven backwards.
 *
 * @type {Array<{diode: number, cells: Array<number>, columns: Array<number>, anode: number, cathode: number}>}
 */
export const BLOCKS = [ 0, 1, 2 ].map( ( d ) => ( { diode: d, cells: [ 20 * d, 20 * d + 19 ], columns: [ 2 * d, 2 * d + 1 ], anode: d, cathode: d + 1 } ) );

/**
 * The cell at a place on the panel.
 *
 * @param {number} column - 0 to 5, from +Z.
 * @param {number} row - 0 to 9, from the top end.
 * @return {number} Its index along the string.
 */
export function cellAt( column, row ) {

	return column * 10 + ( column % 2 === 0 ? row : 9 - row );

}

// --- the electrical model ------------------------------------------------------------------------------------------------

/** The maker's ratings at standard test conditions (1000 W/m², AM 1.5, cell at 25 °C) and at NMOT; volts, amps, watts. */
export const RATINGS = {
	stc: { G: 1000, T: 25, P: 300, Vmp: 32.5, Imp: 9.24, Voc: 39.7, Isc: 9.83, efficiency: 0.1833 },
	nmot: { G: 800, Tair: 20, wind: 1, Tcell: 42, P: 222, Vmp: 30.0, Imp: 7.40, Voc: 37.2, Isc: 7.93 },
	area: 1.6368, // m², derived from 1.650 × 0.992
	cells: 60
};

/** The maker's temperature coefficients: per °C as fractions, and in absolute units. */
export const COEFFICIENTS = { power: - 0.0039, voc: - 0.0029, vocVolts: - 0.115, isc: 0.0005, iscAmps: 0.0049 };

/**
 * Single-diode parameters of the whole panel at 1000 W/m² and 25 °C, fitted to the maker's own curve (it gives 299.6 W at
 * 32.2 V and 9.30 A, Isc 9.83 A, Voc 39.67 V): photocurrent `IL` and saturation current `I0` in amps, series and shunt
 * resistance in ohms, and the modified ideality `a` = n Ns k T / q in volts (n = 1.02 per cell).
 */
export const FIT = { IL: 9.834, I0: 1.198e-10, Rs: 0.297, Rsh: 1044, a: 1.5789 };

/** The published California Energy Commission set for the same panel, kept for comparison; same units as `FIT`. */
export const CEC = { IL: 9.7023, I0: 7.212e-11, Rs: 0.2628, Rsh: 1116.5, a: 1.5495 };

/**
 * The stand-in bypass diode, 15SQ045, as an exponential through its published 0.48 V at 15 A with a slope of 0.0418 V for
 * every factor e in current, which gives 0.46 V at 9.3 A (the slope assumed).
 */
export const BYPASS = { nVt: 0.0418, Is: 1.56e-4 };

const BOLTZMANN = 8.617333262e-5, GAP = 1.121, GAP_SLOPE = - 0.0002677, T_REF = 298.15;

/**
 * Scales a single-diode parameter set from 1000 W/m² and 25 °C to other light and cell temperature: the photocurrent in
 * proportion to the light and rising 4.9 mA per °C, the shunt resistance inversely with the light, `a` with the absolute
 * temperature, and `I0` as T³ exp( −Eg / kT ) with a band gap of 1.121 eV falling 0.027 % per °C. With `FIT` this gives the
 * maker's curves at 800, 600 and 400 W/m² to within half a percent and follows the published power coefficient.
 *
 * @param {number} G - Light on the cells, W/m².
 * @param {number} [T=25] - Cell temperature, °C.
 * @param {Object} [p=FIT] - A set at 1000 W/m² and 25 °C.
 * @param {number} [cells=1] - Divide `a`, `Rs` and `Rsh` by 60 for one cell of the panel.
 * @param {Object} [out]
 * @return {{IL: number, I0: number, Rs: number, Rsh: number, a: number}}
 */
export function conditions( G, T = 25, p = FIT, cells = 1, out = {} ) {

	const Tk = T + 273.15, Eg = GAP * ( 1 + GAP_SLOPE * ( T - 25 ) );
	out.IL = Math.max( 0, G ) / 1000 * ( p.IL + COEFFICIENTS.iscAmps * ( T - 25 ) );
	out.I0 = p.I0 * ( Tk / T_REF ) ** 3 * Math.exp( GAP / ( BOLTZMANN * T_REF ) - Eg / ( BOLTZMANN * Tk ) );
	out.a = p.a * Tk / T_REF / cells;
	out.Rs = p.Rs / cells;
	out.Rsh = ( G > 1 ? p.Rsh * 1000 / G : p.Rsh * 1000 ) / cells;
	return out;

}

/**
 * The current at a voltage, from I = IL − I0 ( exp( ( V + I Rs ) / a ) − 1 ) − ( V + I Rs ) / Rsh, by Newton's method.
 *
 * @param {number} V - Volts.
 * @param {Object} c - From `conditions`.
 * @return {number} Amps.
 */
export function current( V, c ) {

	let I = c.IL;
	for ( let k = 0; k < 50; k ++ ) {

		const vd = V + I * c.Rs, e = Math.exp( Math.min( vd / c.a, 300 ) );
		const f = c.IL - c.I0 * ( e - 1 ) - vd / c.Rsh - I, d = - c.I0 * e * c.Rs / c.a - c.Rs / c.Rsh - 1, step = f / d;
		I -= step;
		if ( Math.abs( step ) < 1e-9 ) break;

	}

	return I;

}

/**
 * The voltage at a current, including a cell driven backwards when the current is more than it makes, by bisection.
 *
 * @param {number} I - Amps.
 * @param {Object} c - From `conditions`.
 * @return {number} Volts.
 */
export function voltage( I, c ) {

	let lo = - ( Math.abs( I ) + 1 ) * c.Rsh - 1, hi = c.a * Math.log( c.IL / c.I0 + 1 ) + 1e-6;
	for ( let k = 0; k < 60; k ++ ) {

		const V = ( lo + hi ) / 2, vd = V + I * c.Rs, f = c.IL - c.I0 * ( Math.exp( Math.min( vd / c.a, 300 ) ) - 1 ) - vd / c.Rsh - I;
		if ( f > 0 ) lo = V;
		else hi = V;

	}

	return ( lo + hi ) / 2;

}

/**
 * The open-circuit voltage.
 *
 * @param {Object} c - From `conditions`.
 * @return {number} Volts.
 */
export function openVoltage( c ) {

	if ( c.IL <= 0 ) return 0;
	let V = c.a * Math.log( c.IL / c.I0 + 1 );
	for ( let k = 0; k < 30; k ++ ) {

		const e = Math.exp( V / c.a );
		V -= ( c.IL - c.I0 * ( e - 1 ) - V / c.Rsh ) / ( - c.I0 * e / c.a - 1 / c.Rsh );

	}

	return V;

}

/**
 * The maximum power point, by a golden-section search between short and open circuit.
 *
 * @param {Object} c - From `conditions`.
 * @param {Object} [out]
 * @return {{V: number, I: number, P: number, Voc: number, Isc: number, R: number}} Volts, amps, watts and the load in ohms
 *     that holds the panel there.
 */
export function maximum( c, out = {} ) {

	const Voc = openVoltage( c );
	let lo = 0, hi = Voc;
	for ( let k = 0; k < 60; k ++ ) {

		const m1 = hi - ( hi - lo ) * 0.618034, m2 = lo + ( hi - lo ) * 0.618034;
		if ( m1 * current( m1, c ) < m2 * current( m2, c ) ) lo = m1;
		else hi = m2;

	}

	out.V = ( lo + hi ) / 2;
	out.I = Math.max( 0, current( out.V, c ) );
	out.P = out.V * out.I;
	out.Voc = Voc;
	out.Isc = Math.max( 0, current( 0, c ) );
	out.R = out.I > 0 ? out.V / out.I : Infinity;
	return out;

}

/**
 * The panel's maximum power point in sunlight, the one call most figures need.
 *
 * @param {number} G - W/m².
 * @param {number} [T=25] - Cell temperature, °C.
 * @param {Object} [out]
 * @return {{V: number, I: number, P: number, Voc: number, Isc: number, R: number, efficiency: number}}
 */
export function panel( G, T = 25, out = {} ) {

	maximum( conditions( G, T, FIT, 1, _c ), out );
	out.efficiency = G > 0 ? out.P / ( G * RATINGS.area ) : 0;
	return out;

}

/**
 * The cell temperature on a still day from the air temperature and the light, by the panel's NMOT of 42 °C at 800 W/m² and
 * 20 °C air: T = Tair + ( 42 − 20 ) / 800 × G.
 *
 * @param {number} Tair - °C.
 * @param {number} G - W/m².
 * @return {number} °C.
 */
export function cellTemperature( Tair, G ) {

	return Tair + ( RATINGS.nmot.Tcell - RATINGS.nmot.Tair ) / RATINGS.nmot.G * G;

}

/**
 * The voltage across one block of twenty cells, with its bypass diode if `bypass`, when the string carries a current. Each
 * cell is the fitted cell with its own share of light; reverse breakdown is left out.
 *
 * @param {number} I - String current, amps.
 * @param {ArrayLike<number>} light - Light on each of the 60 cells as a share of `G`, 0 to 1, by string index.
 * @param {number} block - 0, 1 or 2.
 * @param {number} G - W/m².
 * @param {number} [T=25] - °C.
 * @param {boolean} [bypass=true]
 * @return {number} Volts, negative while the block is driven backwards or bypassed.
 */
export function blockVoltage( I, light, block, G, T = 25, bypass = true ) {

	const c = conditions( G, T, FIT, 60, _cell ), base = c.IL, first = block * 20;
	const cells = ( Ic ) => {

		let v = 0;
		for ( let k = first; k < first + 20; k ++ ) {

			c.IL = base * light[ k ];
			v += voltage( Ic, c );

		}

		c.IL = base;
		return v;

	};

	const v = cells( I );
	if ( ! bypass || v >= 0 || I <= 0 ) return v;
	// the diode takes the share of the current that the cells cannot pass: split it so that both see the same voltage
	const forward = ( x ) => BYPASS.nVt * Math.log( Math.max( 0, x ) / BYPASS.Is + 1 );
	let lo = 0, hi = I;
	for ( let k = 0; k < 40; k ++ ) {

		const Ic = ( lo + hi ) / 2;
		if ( cells( Ic ) + forward( I - Ic ) > 0 ) lo = Ic;
		else hi = Ic;

	}

	return - forward( I - ( lo + hi ) / 2 );

}

/**
 * The whole string's voltage at a current: the three blocks in series.
 *
 * @param {number} I - Amps.
 * @param {ArrayLike<number>} light - Share of light on each cell, by string index.
 * @param {number} G - W/m².
 * @param {number} [T=25] - °C.
 * @param {boolean} [bypass=true]
 * @return {number} Volts.
 */
export function stringVoltage( I, light, G, T = 25, bypass = true ) {

	return blockVoltage( I, light, 0, G, T, bypass ) + blockVoltage( I, light, 1, G, T, bypass ) + blockVoltage( I, light, 2, G, T, bypass );

}

const _c = {}, _cell = {};

// --- construction helpers ------------------------------------------------------------------------------------------------

/** Signed area of an outline of [ a, b ] points. */
function area( pts ) {

	let a = 0;
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ], q = pts[ ( i + 1 ) % pts.length ];
		a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];

	}

	return a / 2;

}

/** Turns a triangle soup inside out if its faces look inwards. */
function outward( g ) {

	const p = g.attributes.position.array;
	let volume = 0;
	for ( let i = 0; i < p.length; i += 9 ) {

		volume += p[ i ] * ( p[ i + 4 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 7 ] ) - p[ i + 1 ] * ( p[ i + 3 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 6 ] ) + p[ i + 2 ] * ( p[ i + 3 ] * p[ i + 7 ] - p[ i + 4 ] * p[ i + 6 ] );

	}

	if ( volume >= 0 ) return g;
	const n = g.attributes.normal ? g.attributes.normal.array : null;
	for ( const a of n ? [ p, n ] : [ p ] ) {

		for ( let i = 0; i < a.length; i += 9 ) for ( let c = 0; c < 3; c ++ ) {

			const t = a[ i + 3 + c ];
			a[ i + 3 + c ] = a[ i + 6 + c ];
			a[ i + 6 + c ] = t;

		}

	}

	if ( n ) for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}

/**
 * A closed solid between two ends of the same 2D outline, with straight holes through it. Each end maps the outline's [ a, b ]
 * points to 3D, so the solid can be a straight prism or a bar mitred at both ends.
 *
 * @param {Array<Array<number>>} outline - [ a, b ] points.
 * @param {Array<Array<Array<number>>>} holes
 * @param {function(Array<number>):Array<number>} start - Maps a point to 3D at the first end.
 * @param {function(Array<number>):Array<number>} end - The same at the other end.
 * @param {number} [crease=40]
 * @return {BufferGeometry}
 */
function between( outline, holes, start, end, crease = 40 ) {

	if ( area( outline ) < 0 ) outline = outline.slice().reverse();
	holes = holes.map( ( h ) => area( h ) > 0 ? h.slice().reverse() : h );
	const pos = [], push = ( p ) => pos.push( p[ 0 ], p[ 1 ], p[ 2 ] );
	const wall = ( ring ) => {

		for ( let i = 0; i < ring.length; i ++ ) {

			const a = ring[ i ], b = ring[ ( i + 1 ) % ring.length ];
			push( start( a ) ); push( start( b ) ); push( end( b ) );
			push( start( a ) ); push( end( b ) ); push( end( a ) );

		}

	};

	wall( outline );
	for ( const h of holes ) wall( h );
	const contour = outline.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), inner = holes.map( ( h ) => h.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ) );
	const all = [ ...outline, ...holes.flat() ];
	for ( const [ a, b, c ] of ShapeUtils.triangulateShape( contour, inner ) ) {

		const A = all[ a ], Bp = all[ b ], Cp = all[ c ], facing = ( Bp[ 0 ] - A[ 0 ] ) * ( Cp[ 1 ] - A[ 1 ] ) - ( Bp[ 1 ] - A[ 1 ] ) * ( Cp[ 0 ] - A[ 0 ] );
		if ( Math.abs( facing ) < 1e-9 ) continue;
		const [ q, r ] = facing > 0 ? [ Bp, Cp ] : [ Cp, Bp ];
		push( start( A ) ); push( start( r ) ); push( start( q ) );
		push( end( A ) ); push( end( q ) ); push( end( r ) );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return outward( parts.finish( g, crease ) );

}

/**
 * A flat solid lying in the XZ plane between two heights, from an outline of [ x, z ] points.
 *
 * @param {Array<Array<number>>} outline
 * @param {number} y0
 * @param {number} y1
 * @param {Array<Array<Array<number>>>} [holes]
 * @return {BufferGeometry}
 */
function slab( outline, y0, y1, holes = [] ) {

	return between( outline, holes, ( p ) => [ p[ 0 ], y0, p[ 1 ] ], ( p ) => [ p[ 0 ], y1, p[ 1 ] ] );

}

/** A rectangle of [ x, z ] points with rounded corners, anticlockwise. */
function rounded( x0, x1, z0, z1, r, steps = 4 ) {

	const out = [];
	if ( r <= 0 ) return [[ x0, z0 ], [ x1, z0 ], [ x1, z1 ], [ x0, z1 ]];
	for ( const [ cx, cz, a0 ] of [[ x1 - r, z0 + r, - 90 ], [ x1 - r, z1 - r, 0 ], [ x0 + r, z1 - r, 90 ], [ x0 + r, z0 + r, 180 ]] ) {

		for ( let i = 0; i <= steps; i ++ ) {

			const a = ( a0 + 90 * i / steps ) * DEG;
			out.push( [ cx + r * Math.cos( a ), cz + r * Math.sin( a ) ] );

		}

	}

	return out;

}

/** A circle of [ a, b ] points. */
function ring( r, n = 24, a = 0, b = 0 ) {

	const out = [];
	for ( let i = 0; i < n; i ++ ) out.push( [ a + r * Math.cos( i / n * Math.PI * 2 ), b + r * Math.sin( i / n * Math.PI * 2 ) ] );
	return out;

}

/**
 * A strip of rectangular section along a path, such as a ribbon.
 *
 * @param {Array<Array<number>>} pts - Centre line, [ x, y, z ].
 * @param {Array<number>} across - Direction of the strip's width, square to the path.
 * @param {number} width
 * @param {number} thickness
 * @return {BufferGeometry}
 */
function band( pts, across, width, thickness ) {

	const W = sculpt.unit( across ), rings = [];
	for ( let i = 0; i < pts.length; i ++ ) {

		const t = sculpt.unit( sculpt.sub( pts[ Math.min( i + 1, pts.length - 1 ) ], pts[ Math.max( i - 1, 0 ) ] ) ), N = sculpt.unit( sculpt.cross( W, t ) ), p = pts[ i ];
		const a = width / 2, b = thickness / 2;
		rings.push( [ sculpt.add( sculpt.add( p, W, a ), N, b ), sculpt.add( sculpt.add( p, W, - a ), N, b ), sculpt.add( sculpt.add( p, W, - a ), N, - b ), sculpt.add( sculpt.add( p, W, a ), N, - b ) ] );

	}

	return outward( sculpt.loft( rings, { crease: 50 } ) );

}

/** A solid of revolution about X from [ radius, x ] pairs, listed anticlockwise as for `parts.revolve`. */
function turned( profile, segments = 32 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).rotateZ( - Math.PI / 2 ) );

}

/** Many boxes [ x0, x1, y0, y1, z0, z1 ] as one triangle soup, faces outwards, with flat normals. */
function boxes( list ) {

	const pos = [], nor = [];
	const face = ( a, b, c, d, n ) => {

		pos.push( ...a, ...b, ...c, ...a, ...c, ...d );
		for ( let i = 0; i < 6; i ++ ) nor.push( ...n );

	};

	for ( const [ x0, x1, y0, y1, z0, z1 ] of list ) {

		face( [ x0, y1, z0 ], [ x0, y1, z1 ], [ x1, y1, z1 ], [ x1, y1, z0 ], [ 0, 1, 0 ] );
		face( [ x0, y0, z0 ], [ x1, y0, z0 ], [ x1, y0, z1 ], [ x0, y0, z1 ], [ 0, - 1, 0 ] );
		face( [ x0, y0, z1 ], [ x1, y0, z1 ], [ x1, y1, z1 ], [ x0, y1, z1 ], [ 0, 0, 1 ] );
		face( [ x0, y0, z0 ], [ x0, y1, z0 ], [ x1, y1, z0 ], [ x1, y0, z0 ], [ 0, 0, - 1 ] );
		face( [ x1, y0, z0 ], [ x1, y1, z0 ], [ x1, y1, z1 ], [ x1, y0, z1 ], [ 1, 0, 0 ] );
		face( [ x0, y0, z0 ], [ x0, y0, z1 ], [ x0, y1, z1 ], [ x0, y1, z0 ], [ - 1, 0, 0 ] );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( nor, 3 ) );
	g.userData.creased = true;
	return g;

}

// --- parts ---------------------------------------------------------------------------------------------------------------

/**
 * The frame's section A-A as [ d, y ] points, d inwards from the frame's outer face and y up from its rear face: the outer
 * wall with its rounded corner, the lip over the glass, the groove that holds the laminate, the hollow under it, and the
 * start of the back flange. The rest of the flange is a separate plate so that the slots can be cut through it.
 *
 * @return {{outline: Array<Array<number>>, hollow: Array<Array<number>>}}
 */
function frameSection() {

	const t = F.wall, top = CS6K.depth, r = F.round, groove = L.groove, outline = [[ 0, 0 ], [ F.inner, 0 ], [ F.inner, groove ], [ t, groove ], [ t, L.lip ], [ F.lip, L.lip ], [ F.lip, top ]];
	for ( let i = 0; i <= 5; i ++ ) {

		const a = ( 90 + 18 * i ) * DEG;
		outline.push( [ r + r * Math.cos( a ), top - r + r * Math.sin( a ) ] );

	}

	return { outline, hollow: [[ t, t ], [ F.inner - t, t ], [ F.inner - t, groove - t ], [ t, groove - t ]] };

}

/** The four sides of the frame: where each lies, which way is in, and its outer length. */
const SIDES = [
	{ name: 'top', length: CS6K.width, place: ( s, d, y ) => [ HALF_L - d, y, s ] },
	{ name: 'bottom', length: CS6K.width, place: ( s, d, y ) => [ - HALF_L + d, y, s ] },
	{ name: 'left', length: CS6K.length, place: ( s, d, y ) => [ s, y, HALF_W - d ] },
	{ name: 'right', length: CS6K.length, place: ( s, d, y ) => [ s, y, - HALF_W + d ] }
];

/** The frame: four mitred bars of the section and the four flange plates with the mounting slots and grounding holes. */
function frameGeometry() {

	const { outline, hollow } = frameSection(), pieces = [], S = CS6K.slot, G = CS6K.ground;
	for ( const side of SIDES ) {

		const half = side.length / 2;
		pieces.push( between( outline, [ hollow ], ( p ) => side.place( - ( half - p[ 0 ] ), p[ 0 ], p[ 1 ] ), ( p ) => side.place( half - p[ 0 ], p[ 0 ], p[ 1 ] ) ) );
		// the flange beyond the hollow, mitred at its corners, with its holes in the side's own [ along, in ] terms
		const plate = [[ - ( half - F.inner ), F.inner ], [ half - F.inner, F.inner ], [ half - F.flange, F.flange ], [ - ( half - F.flange ), F.flange ]];
		const holes = [];
		if ( side.length === CS6K.length ) {

			for ( const at of [ - S.outer / 2, - S.inner / 2, S.inner / 2, S.outer / 2 ] ) holes.push( rounded( at - S.along / 2, at + S.along / 2, S.from - S.across / 2, S.from + S.across / 2, S.across / 2 - 0.01, 4 ) );
			holes.push( ring( G.diameter / 2, 16, HALF_L - G.from, G.at ) );

		} else {

			for ( const at of [ - ( half - G.from ), half - G.from ] ) holes.push( ring( G.diameter / 2, 16, at, G.at ) );

		}

		const map = ( y ) => ( p ) => side.place( p[ 0 ], p[ 1 ], y );
		pieces.push( between( plate, holes, map( 0 ), map( F.wall ) ) );

	}

	return electronics.fuse( pieces );

}

/** One cell's outline: a square with its corners cut by the wafer's circle, as [ u, z ] points. */
function cellOutline( inset = 0 ) {

	const h = C.side / 2 - inset, c = C.chamfer - inset * 0.41;
	return [[ h, - h + c ], [ h, h - c ], [ h - c, h ], [ - h + c, h ], [ - h, h - c ], [ - h, - h + c ], [ - h + c, - h ], [ h - c, - h ]];

}

/** Half the width of the cell across Z at a place u along it, for the cut corners. */
function cellHalf( u ) {

	const h = C.side / 2;
	return Math.min( h, h + ( h - C.chamfer ) - Math.abs( u ) );

}

/** Where the five busbars lie across a cell, mm from its middle. */
export const BUSBARS = [ - 2, - 1, 0, 1, 2 ].map( ( k ) => k * C.pitch );

/** The fingers of one cell: thin printed lines square to the busbars, at the assumed pitch, short of the cut corners. */
function fingerGeometry() {

	const list = [], f = C.finger, y0 = C.wafer, n = Math.floor( ( C.side - 2 ) / f.pitch );
	for ( let i = 0; i < n; i ++ ) {

		const u = ( i - ( n - 1 ) / 2 ) * f.pitch, w = cellHalf( u ) - 1.0;
		list.push( [ u - f.width / 2, u + f.width / 2, y0, y0 + f.height, - w, w ] );

	}

	return boxes( list );

}

/** The five printed busbars of one cell. */
function busbarGeometry() {

	const h = C.side / 2 - 1.5, y0 = C.wafer;
	return parts.finish( boxes( BUSBARS.map( ( z ) => [ - h, h, y0, y0 + C.print, z - C.busbar / 2, z + C.busbar / 2 ] ) ), 40 );

}

/**
 * The five ribbons that join one cell to the next along the string, in the first cell's frame: under its back from end to end,
 * up through the gap, and along the front of the next cell, whose middle is at u = PITCH.
 */
function ribbonGeometry() {

	const h = C.side / 2, R = CS6K.ribbon, below = - R.thickness / 2, above = C.wafer + C.print + R.thickness / 2, mid = h + C.gap / 2;
	return parts.assemble( BUSBARS.map( ( z ) => band( sculpt.filletPath( [[ - h + 3, below, z ], [ mid - 0.9, below, z ], [ mid + 0.9, above, z ], [ PITCH + h - 3, above, z ]], 0.6, 0.3 ), [ 0, 0, 1 ], R.width, R.thickness ) ) );

}

/** Where the cross ribbons run at each end of the panel, mm along X, and which columns each joins. */
const ENDS = {
	top: [ { columns: [ 0 ], x: 809, tap: 0 }, { columns: [ 1, 2 ], x: 801, tap: 1 }, { columns: [ 3, 4 ], x: 801, tap: 2 }, { columns: [ 5 ], x: 809, tap: 3 } ],
	bottom: [ { columns: [ 0, 1 ], x: - 802 }, { columns: [ 2, 3 ], x: - 802 }, { columns: [ 4, 5 ], x: - 802 } ]
};

/** The middle of the junction box along X, and the place where the ribbon ends come through the backsheet. */
const BOX_X = HALF_L - B.fromTop - B.along / 2, TAP_X = BOX_X - 2;

/**
 * The ribbons at the ends of each column, the cross ribbons at the ends of the panel and the four ribbon ends that come
 * through the backsheet into the box, as one solid, together with the centre line of each piece for the current's path.
 */
function busGeometry() {

	const pieces = [], R = CS6K.ribbon, W = CS6K.bus, front = L.cellBottom + C.wafer + C.print + R.thickness / 2, back = L.cellBottom - R.thickness / 2, mid = L.cellBottom + C.wafer / 2;
	const h = C.side / 2, top = 4.5 * PITCH + h, bottom = - top;
	// the ribbons from the first and last cells of each column out to their cross ribbon
	for ( let c = 0; c < 6; c ++ ) {

		const first = STRING[ c * 10 ], last = STRING[ c * 10 + 9 ], z0 = first.z;
		const firstEnd = first.along < 0 ? ENDS.top : ENDS.bottom, lastEnd = last.along < 0 ? ENDS.bottom : ENDS.top;
		const xf = firstEnd.find( ( e ) => e.columns.includes( c ) ).x, xl = lastEnd.find( ( e ) => e.columns.includes( c ) ).x;
		for ( const z of BUSBARS ) {

			// on the front of the column's first cell, from its far end out to the cross ribbon
			pieces.push( band( [[ first.x + first.along * ( h - 3 ), front, z0 + z ], [ xf + Math.sign( xf ) * 2, front, z0 + z ]], [ 0, 0, 1 ], R.width, R.thickness ) );
			// under the back of its last cell
			pieces.push( band( [[ last.x - last.along * ( h - 3 ), back, z0 + z ], [ xl + Math.sign( xl ) * 2, back, z0 + z ]], [ 0, 0, 1 ], R.width, R.thickness ) );

		}

	}

	const spans = [], reach = BUSBARS[ 4 ] + R.width;
	for ( const end of [ ...ENDS.top, ...ENDS.bottom ] ) {

		let z0 = Infinity, z1 = - Infinity;
		for ( const c of end.columns ) {

			const z = ( 2.5 - c ) * PITCH;
			z0 = Math.min( z0, z - reach );
			z1 = Math.max( z1, z + reach );

		}

		if ( end.tap !== undefined ) {

			z0 = Math.min( z0, B.rails[ end.tap ] - W.width / 2 );
			z1 = Math.max( z1, B.rails[ end.tap ] + W.width / 2 );

		}

		spans.push( [ end.x, z0, z1 ] );
		pieces.push( slab( [[ end.x - W.width / 2, z0 ], [ end.x + W.width / 2, z0 ], [ end.x + W.width / 2, z1 ], [ end.x - W.width / 2, z1 ]], mid - W.thickness / 2, mid + W.thickness / 2 ) );

	}

	// the four ends that run behind the cells to the box, through the backsheet and onto the rails
	const taps = [], tapY = L.cellBottom - R.thickness - W.tap / 2 - 0.01, railFace = L.rear - B.wall - B.rail.thickness - W.tap / 2;
	for ( const end of ENDS.top ) {

		const z = B.rails[ end.tap ];
		const path = sculpt.filletPath( [[ end.x, tapY, z ], [ TAP_X + 4, tapY, z ], [ TAP_X, tapY - 1.5, z ], [ TAP_X, railFace + 1.2, z ], [ TAP_X - 4, railFace, z ], [ TAP_X - 16, railFace, z ]], 1.2, 0.3 );
		pieces.push( band( path, [ 0, 0, 1 ], W.width, W.tap ) );
		taps.push( path );

	}

	return { geometry: parts.assemble( pieces, [], true ), spans, taps, top, bottom };

}

/** The junction box's tray, glued to the backsheet: a floor and four walls, open towards the lid. */
function trayGeometry() {

	const x0 = BOX_X - B.along / 2, x1 = BOX_X + B.along / 2, z0 = - B.across / 2, z1 = B.across / 2, w = B.wall;
	const outer = rounded( x0, x1, z0, z1, B.corner ), inner = rounded( x0 + w, x1 - w, z0 + w, z1 - w, B.corner - w );
	const lidTop = L.boxBottom + B.lid;
	const pieces = [ slab( outer, L.rear - w, L.rear ), slab( outer, lidTop, L.rear - w, [ inner ] ) ];
	// the two glands where the cables leave the lower side of the box
	for ( const z of [ CS6K.cable.apart / 2, - CS6K.cable.apart / 2 ] ) {

		const g = turned( [[ 0, - 9 ], [ 4.4, - 9 ], [ 4.4, - 7.5 ], [ 5.0, - 7 ], [ 5.0, - 2 ], [ 5.5, - 1.5 ], [ 5.5, 0.5 ], [ 0, 0.5 ]], 28 );
		pieces.push( g.applyMatrix4( new Matrix4().makeTranslation( x0, CABLE_Y, z ) ) );

	}

	return electronics.fuse( pieces );

}

/** Height of the cables' centre where they leave the box, mm. */
const CABLE_Y = L.rear - B.wall - B.rail.thickness - CS6K.cable.diameter / 2;

/** The lid, a shallow cover with a bevelled rim. */
function lidGeometry() {

	const x0 = BOX_X - B.along / 2, x1 = BOX_X + B.along / 2, z0 = - B.across / 2, z1 = B.across / 2;
	const y0 = L.boxBottom, y1 = y0 + B.lid, bevel = 1.2, rim = rounded( x0, x1, z0, z1, B.corner ), inner = rounded( x0 + bevel, x1 - bevel, z0 + bevel, z1 - bevel, B.corner - bevel );
	const pieces = [ slab( rim, y0 + bevel, y1 ) ];
	// the bevel: a loft from the rim down to the smaller outline
	const ringAt = ( pts, y ) => pts.map( ( p ) => [ p[ 0 ], y, p[ 1 ] ] );
	pieces.push( outward( sculpt.loft( [ ringAt( rim, y0 + bevel ), ringAt( inner, y0 ) ], { crease: 30 } ) ) );
	return electronics.fuse( pieces );

}

/** The four terminal rails on the box's floor. */
function railGeometry() {

	const R = B.rail, x0 = BOX_X - B.along / 2, y1 = L.rear - B.wall, y0 = y1 - R.thickness;
	return parts.assemble( B.rails.map( ( z ) => slab( rounded( x0 + R.from, x0 + R.to, z - R.width / 2, z + R.width / 2, 0.8, 2 ), y0, y1 ) ) );

}

/** Where the diodes sit along X, and the height of their axis. */
const DIODE_X = BOX_X + 22, DIODE_Y = L.rear - B.wall - B.rail.thickness - 6;

/** The three diode bodies, each across a pair of rails, as one solid, and their cathode bands, as another. */
function diodeGeometry() {

	const D = CS6K.diode, r = D.diameter / 2, half = D.length / 2, bodies = [], bands = [], leads = [];
	for ( let d = 0; d < 3; d ++ ) {

		const za = B.rails[ d ], zc = B.rails[ d + 1 ], mid = ( za + zc ) / 2;
		// the body along X then turned to run along Z, anode towards +Z; the band marks the cathode end, towards −Z
		const place = new Matrix4().makeRotationY( Math.PI / 2 ).premultiply( new Matrix4().makeTranslation( DIODE_X, DIODE_Y, mid ) );
		bodies.push( turned( [[ 0, - half ], [ r - 0.5, - half ], [ r, - half + 0.5 ], [ r, half - 0.5 ], [ r - 0.5, half ], [ 0, half ]], 32 ).applyMatrix4( place ) );
		bands.push( turned( [[ r - 0.2, half - 2.6 ], [ r + 0.04, half - 2.6 ], [ r + 0.04, half - 1.0 ], [ r - 0.2, half - 1.0 ]], 32 ).applyMatrix4( place ) );
		// leads: straight out of each end, then bent up onto the rail
		const face = L.rear - B.wall - B.rail.thickness;
		for ( const [ z, s ] of [[ za, 1 ], [ zc, - 1 ]] ) {

			const pts = sculpt.filletPath( [[ DIODE_X, DIODE_Y, mid + s * ( half - 0.5 ) ], [ DIODE_X, DIODE_Y, z ], [ DIODE_X, face - D.lead / 2, z ], [ DIODE_X - 6, face - D.lead / 2, z ]], 1.6, 0.3 );
			leads.push( outward( sculpt.sweep( pts, D.lead / 2, { around: 8 } ) ) );

		}

	}

	return { bodies: parts.assemble( bodies ), bands: parts.assemble( bands ), leads: parts.assemble( leads ) };

}

/** The centre lines of the two cables, (−) at +Z and (+) at −Z, each from its rail out of the box and down the back. */
function cablePaths() {

	const x0 = BOX_X - B.along / 2, lying = L.rear - CS6K.cable.diameter / 2 - 0.05, endX = x0 - CS6K.cable.length;
	return [ 1, - 1 ].map( ( s ) => {

		const rail = B.rails[ s > 0 ? 0 : 3 ], z = s * CS6K.cable.apart / 2;
		return sculpt.smoothPath( [[ x0 + 24, CABLE_Y, rail ], [ x0 + 6, CABLE_Y, z ], [ x0 - 20, CABLE_Y + 1, z ], [ x0 - 70, lying, z ], [ endX + 60, lying, z ], [ endX + 5, CONNECTOR_Y, z ], [ endX, CONNECTOR_Y, z ]], 10 );

	} );

}

/** Height of the connectors' axis, mm. */
const CONNECTOR_Y = L.rear - CS6K.connector.diameter / 2 - 0.4;

/** A T4-type connector body, its outline assumed: a ribbed nut on the cable, a body and a coupling sleeve; along −X from x = 0. */
function connectorGeometry( male ) {

	const r = CS6K.connector.diameter / 2, n = CS6K.connector.length, profile = [[ 0, 0 ], [ 3.4, 0 ]];
	// the nut, with five ribs for the grip
	for ( let i = 0; i < 5; i ++ ) profile.push( [ r - 1.2, - 1 - i * 3 ], [ r - 0.4, - 1.6 - i * 3 ], [ r - 0.4, - 2.8 - i * 3 ], [ r - 1.2, - 3.4 - i * 3 ] );
	profile.push( [ r - 1.2, - 17 ], [ r, - 18 ], [ r, - 44 ] );
	if ( male ) profile.push( [ r - 2.2, - 45 ], [ r - 2.2, - n ], [ 2.5, - n ] );
	else profile.push( [ r - 0.6, - 45 ], [ r - 0.6, - n ], [ 3.2, - n ] );
	profile.push( [ 0, - n ] );
	return turned( profile.reverse().map( ( [ a, b ] ) => [ a, b ] ), 32 );

}

/** Each group that moves apart when the panel is taken apart, and how far, in steps of `EXPLODE` along Y. */
export const APART = { frame: 3.2, glass: 2.2, frontEva: 1.1, cells: 0, backEva: - 1.1, backsheet: - 2.2, box: - 3.4 };

/** Millimetres of one step of `APART`. */
export const EXPLODE = 110;

/**
 * The model. Everything hangs from `root`; the layers move apart along Y with `explode`, `cut` opens it across, `shade` dims
 * any cell and `paint` colours one, and `path` traces the current from the (−) connector through every cell to the (+) one.
 *
 * @example
 * const panel = new PanelModel();
 * scene.add( panel.root );
 * panel.explode( 0.5 ).shade( 12, 0.8 );
 * // in draw, after the root's world matrix is current
 * panel.update();
 */
export class PanelModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for frame, glass, eva, cell, rear, busbar, finger, ribbon, backsheet, box, lid,
	 *     rail, diode, band, lead, cable, connector and label.
	 * @param {number} [o.glass=0.16] - Opacity of the glass, which is drawn as a wash so that the cells show through.
	 * @param {number} [o.eva=0.12] - Opacity of the encapsulant sheets.
	 */
	constructor( o = {} ) {

		const K = this.colors = Object.assign( {
			frame: '#C9CDD2', glass: '#CFE2E4', eva: '#EEF0E8', cell: '#243247', rear: '#A9ADB2', busbar: '#D6D8DA', finger: '#B9BEC4',
			ribbon: '#C4C8CC', backsheet: '#F1F0EB', box: '#34373B', lid: '#3C3F44', rail: '#C9B38A', diode: '#2A2B2E', band: '#B8BCC2',
			lead: '#C9CDD2', cable: '#2E3033', connector: '#36393D', label: '#D3D7DC'
		}, o.colors );
		const small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name. */
		this.meshes = {};
		/** The groups that move apart, front to back. */
		this.groups = {};
		for ( const key of Object.keys( APART ) ) root.add( this.groups[ key ] = new Group() );
		const G = this.groups, M = this.meshes, add = ( group, name, mesh ) => {

			G[ group ].add( mesh );
			M[ name ] = mesh;
			return mesh;

		};

		// --- frame, glass, the two encapsulant sheets and the backsheet
		add( 'frame', 'frame', part( frameGeometry(), K.frame ) );
		const e = F.inset, sheet = [[ - HALF_L + e, - HALF_W + e ], [ HALF_L - e, - HALF_W + e ], [ HALF_L - e, HALF_W - e ], [ - HALF_L + e, HALF_W - e ]];
		add( 'glass', 'glass', part( slab( sheet, L.glassBottom, L.glassTop ), K.glass, { ghost: o.glass !== undefined ? o.glass : 0.16 } ) );
		const veil = o.eva !== undefined ? o.eva : 0.12;
		add( 'frontEva', 'frontEva', part( slab( sheet, L.cellTop, L.glassBottom ), K.eva, { ghost: veil } ) );
		add( 'backEva', 'backEva', part( slab( sheet, L.evaBottom, L.cellBottom ), K.eva, { ghost: veil } ) );
		add( 'backsheet', 'backsheet', part( slab( sheet, L.rear, L.evaBottom ), K.backsheet ) );
		const label = CS6K.label, lx = HALF_L - 120, lz = - HALF_W + F.flange + 30 + label.across / 2;
		add( 'backsheet', 'label', part( slab( [[ lx - label.along / 2, lz - label.across / 2 ], [ lx + label.along / 2, lz - label.across / 2 ], [ lx + label.along / 2, lz + label.across / 2 ], [ lx - label.along / 2, lz + label.across / 2 ]], L.rear - label.thickness, L.rear ), K.label, { silhouettes: false, threshold: 181 } ) );

		// --- the cells, their print and the ribbons between them, each drawn sixty (or fifty-four) times
		const wafer = slab( cellOutline(), C.rear, C.wafer ), rear = slab( cellOutline( 0.4 ), 0, C.rear );
		const place = new Object3D();
		this.cells = add( 'cells', 'cells', inkedInstances( wafer, 60, { color: K.cell, threshold: 40 } ) );
		this.rears = add( 'cells', 'rears', inkedInstances( rear, 60, { color: K.rear, threshold: 40 } ) );
		this.busbars = add( 'cells', 'busbars', inkedInstances( busbarGeometry(), 60, { color: K.busbar, threshold: 40 } ) );
		const fingers = this.fingers = add( 'cells', 'fingers', new InstancedMesh( fingerGeometry(), new HeadlightMaterial( { color: K.finger, cap: 'none', strength: 0.1 } ), 60 ) );
		fingers.frustumCulled = false;
		const links = this.ribbons = add( 'cells', 'ribbons', inkedInstances( ribbonGeometry(), 54, { color: K.ribbon, threshold: 50 } ) );
		let link = 0;
		for ( const cell of STRING ) {

			place.position.set( cell.x, L.cellBottom, cell.z );
			place.rotation.set( 0, cell.along > 0 ? 0 : Math.PI, 0 );
			place.updateMatrix();
			for ( const mesh of [ this.cells, this.rears, this.busbars, fingers ] ) mesh.setMatrixAt( cell.index, place.matrix );
			if ( cell.index % 10 !== 9 ) links.setMatrixAt( link ++, place.matrix );

		}

		for ( const mesh of [ this.cells, this.rears, this.busbars, links ] ) mesh.updateInk();
		fingers.instanceMatrix.needsUpdate = true;
		// the fingers are far finer than a pixel until the panel is seen close up, so they fade in only then
		fingers.material.transparent = true;
		const ratio = getStage().pixelRatio;
		fingers.onBeforeRender = ( renderer, scene, camera ) => {

			renderer.getCurrentViewport( _viewport );
			const px = C.finger.pitch * fingers.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[ 5 ] * _viewport.w / 2 / ratio;
			fingers.material.uniforms.opacity.value = Math.min( 1, Math.max( 0, ( px - 3 ) / 4 ) );

		};

		const bus = busGeometry();
		add( 'cells', 'bus', part( bus.geometry, K.ribbon, { threshold: 50 } ) );


		// --- the junction box with its rails, the three bypass diodes, the cables and their connectors
		add( 'box', 'tray', part( trayGeometry(), K.box ) );
		add( 'box', 'lid', part( lidGeometry(), K.lid ) );
		add( 'box', 'rails', part( railGeometry(), K.rail, small ) );
		const diodes = diodeGeometry();
		add( 'box', 'diodes', part( diodes.bodies, K.diode, small ) );
		add( 'box', 'bands', part( diodes.bands, K.band, small ) );
		add( 'box', 'leads', part( diodes.leads, K.lead, small ) );
		const cables = cablePaths();
		add( 'box', 'cables', part( parts.assemble( cables.map( ( p ) => outward( sculpt.sweep( p, CS6K.cable.diameter / 2, { around: 14 } ) ) ) ), K.cable ) );
		const plug = [];
		for ( const [ k, s ] of [[ 0, 1 ], [ 1, - 1 ]] ) {

			const end = cables[ k ][ cables[ k ].length - 1 ];
			plug.push( connectorGeometry( k === 1 ).applyMatrix4( new Matrix4().makeTranslation( end[ 0 ], CONNECTOR_Y, s * CS6K.cable.apart / 2 ) ) );

		}

		add( 'box', 'connectors', part( parts.assemble( plug ), K.connector ) );

		// ribbons a millimetre wide would be all ink from across the room, so their outlines thin away until seen close, and the
		// outlines of parts a fraction of a millimetre behind an opaque layer are left out while that layer hides them
		const behindBacksheet = ( back ) => back && this.exploded < 0.01 && G.backsheet.visible && M.backsheet.visible;
		const behindCells = ( back ) => ! back && this.exploded < 0.01 && G.cells.visible && M.cells.visible;
		for ( const name of [ 'cells', 'rears' ] ) fine( M[ name ], 1000, behindBacksheet );
		for ( const name of [ 'bus', 'ribbons', 'busbars' ] ) fine( M[ name ], name === 'busbars' ? C.busbar : CS6K.ribbon.width, behindBacksheet );
		for ( const name of [ 'tray', 'rails', 'diodes', 'bands', 'leads' ] ) fine( M[ name ], 1000, behindCells );

		// --- tinting each cell: an instance colour that multiplies the cell's own
		this._base = { cell: new Color( K.cell ), rear: new Color( K.rear ) };
		this._shade = new Float32Array( 60 );
		this._paint = new Float32Array( 60 );
		this._paintColor = Array.from( { length: 60 }, () => new Color() );
		for ( const mesh of [ this.cells, this.rears, fingers ] ) {

			for ( let i = 0; i < 60; i ++ ) mesh.setColorAt( i, _white );
			tinted( mesh.material );

		}

		// --- where things are, for the figures
		/** The middle of the panel, and the radius of the ball around it from there, for framing. */
		this.centre = new Vector3( 0, CS6K.depth / 2, 0 );
		this.extent = radius( root, this.centre );
		/** Model coordinates of each rail where its ribbon lands, (−) end first. */
		this.rails = B.rails.map( ( z ) => new Vector3( TAP_X - 10, L.rear - B.wall - B.rail.thickness, z ) );
		/** The middle of each diode body. */
		this.diodes = B.rails.slice( 0, 3 ).map( ( z, d ) => new Vector3( DIODE_X, DIODE_Y, ( z + B.rails[ d + 1 ] ) / 2 ) );
		/** The far end of each connector, (−) then (+). */
		this.connectors = cables.map( ( p, k ) => new Vector3( p[ p.length - 1 ][ 0 ] - CS6K.connector.length, CONNECTOR_Y, ( k === 0 ? 1 : - 1 ) * CS6K.cable.apart / 2 ) );
		this._cables = cables;
		this._taps = bus.taps;
		this.exploded = 0;
		this.section = null;

	}

	/**
	 * Shows or hides groups (frame, glass, frontEva, cells, backEva, backsheet, box) or meshes by name: frame, glass,
	 * frontEva, backEva, backsheet, label, cells, rears, busbars, fingers, ribbons, bus, tray, lid, rails, diodes, bands,
	 * leads, cables, connectors.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {PanelModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const target = this.groups[ key ] || this.meshes[ key ];
			if ( target ) target.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Takes the panel apart into its layers along Y: the frame furthest in front, then the glass, the front encapsulant, the
	 * cells with their ribbons (which stay where they are), the rear encapsulant, the backsheet with its label, and the
	 * junction box with its cables furthest behind.
	 *
	 * @param {number} t - 0 assembled, 1 fully apart.
	 * @return {PanelModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) this.groups[ key ].position.y = APART[ key ] * EXPLODE * t;
		return this;

	}

	/**
	 * Opens the panel with a plane square to its length, keeping the part towards −X, so that the frame's section and the
	 * layers show at the cut.
	 *
	 * @param {boolean} [on=true]
	 * @param {number} [at=0] - Where along X, mm.
	 * @return {PanelModel}
	 */
	cut( on = true, at = 0 ) {

		if ( this.section === null ) {

			if ( ! on ) return this;
			this.section = new Section( this.root );
			for ( const [ name, angle, spacing ] of HATCH ) this.section.add( this.meshes[ name ], { angle, spacing } );
			// the cells and their print are drawn many times over, so they are clipped without a filled face
			for ( const name of [ 'cells', 'rears', 'busbars', 'fingers', 'ribbons' ] ) {

				this.meshes[ name ].traverse( ( m ) => {

					if ( ! m.material ) return;
					m.material.clippingPlanes = [ this.section.plane ];
					m.material.clipping = true;

				} );

			}

		}

		this.section.enabled = on;
		this.section.local.set( _n.set( - 1, 0, 0 ), at );
		return this;

	}

	/**
	 * Dims a cell, as a shadow would.
	 *
	 * @param {number} cell - Index along the string.
	 * @param {number} amount - 0 in full light, 1 in deep shade.
	 * @return {PanelModel}
	 */
	shade( cell, amount ) {

		this._shade[ cell ] = amount;
		return this._tint( cell );

	}

	/**
	 * Colours a cell, front and back, towards `color`, to pick it out.
	 *
	 * @param {number} cell - Index along the string.
	 * @param {Color|string|number} color
	 * @param {number} [amount=1] - 0 leaves it as it is.
	 * @return {PanelModel}
	 */
	paint( cell, color, amount = 1 ) {

		this._paintColor[ cell ].set( color );
		this._paint[ cell ] = amount;
		return this._tint( cell );

	}

	_tint( i ) {

		const dim = 1 - 0.78 * this._shade[ i ], k = this._paint[ i ], target = this._paintColor[ i ];
		for ( const [ mesh, base ] of [[ this.cells, this._base.cell ], [ this.rears, this._base.rear ], [ this.fingers, null ]] ) {

			if ( base ) _tint.setRGB( ( base.r + ( target.r - base.r ) * k ) / base.r * dim, ( base.g + ( target.g - base.g ) * k ) / base.g * dim, ( base.b + ( target.b - base.b ) * k ) / base.b * dim );
			else _tint.setRGB( dim, dim, dim );
			mesh.setColorAt( i, _tint );
			mesh.instanceColor.needsUpdate = true;

		}

		return this;

	}

	/**
	 * The middle of a cell's front face, in model coordinates.
	 *
	 * @param {number} cell - Index along the string.
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	cellCentre( cell, out = new Vector3() ) {

		const c = STRING[ cell ];
		return out.set( c.x, L.cellTop, c.z );

	}

	/**
	 * The path the current takes through the panel at its maximum power, as points in model coordinates of the assembled
	 * panel: from the (−) connector along its cable into the box, along the first ribbon end and cross ribbon, through every
	 * cell along its middle ribbon, and out through the (+) cable. `cells[ i ]` is the index in `points` of the middle of cell
	 * i, `rails[ k ]` that of the point where the path passes rail k, and `diodes[ d ]` the short path through diode d, from
	 * its anode rail to its cathode rail, for when it conducts.
	 *
	 * @return {{points: Array<Vector3>, cells: Array<number>, rails: Array<number>, diodes: Array<Array<Vector3>>}}
	 */
	path() {

		const points = [], cells = [], rails = [], h = C.side / 2, y = L.cellTop + CS6K.ribbon.thickness;
		const v = ( p ) => points.push( new Vector3( p[ 0 ], p[ 1 ], p[ 2 ] ) );
		const cable = ( k, reverse ) => {

			const p = this._cables[ k ].slice();
			if ( reverse ) p.reverse();
			for ( const q of p ) v( q );

		};

		const tap = ( k, reverse ) => {

			const p = this._taps[ k ].slice();
			if ( ! reverse ) p.reverse();
			for ( const q of p ) v( q );

		};

		v( [ this.connectors[ 0 ].x, CONNECTOR_Y, this.connectors[ 0 ].z ] );
		cable( 0, true );
		rails[ 0 ] = points.length;
		for ( let c = 0; c < 6; c ++ ) {

			const first = STRING[ c * 10 ], last = STRING[ c * 10 + 9 ];
			// into the column from its cross ribbon, through every cell, and out to the next cross ribbon
			if ( c % 2 === 0 ) {

				const end = ENDS.top.find( ( e ) => e.columns.includes( c ) );
				if ( c === 0 ) tap( 0, false );
				v( [ end.x, y, first.z ] );

			} else {

				v( [ - 802, y, first.z ] );

			}

			for ( let j = 0; j < 10; j ++ ) {

				const cell = STRING[ c * 10 + j ];
				if ( j === 0 ) v( [ cell.x - cell.along * h, y, cell.z ] );
				cells[ c * 10 + j ] = points.length;
				v( [ cell.x, y, cell.z ] );

			}

			v( [ last.x + last.along * h, y, last.z ] );
			if ( c % 2 === 1 ) {

				const end = ENDS.top.find( ( e ) => e.columns.includes( c ) );
				rails[ end.tap ] = points.length;
				v( [ end.x, y, last.z ] );
				if ( c === 5 ) tap( 3, true );

			} else {

				v( [ - 802, y, last.z ] );

			}

		}

		cable( 1, false );
		v( [ this.connectors[ 1 ].x, CONNECTOR_Y, this.connectors[ 1 ].z ] );
		const diodes = this.diodes.map( ( c, d ) => {

			const za = B.rails[ d ], zc = B.rails[ d + 1 ], face = L.rear - B.wall - B.rail.thickness;
			return [[ DIODE_X, face, za ], [ DIODE_X, DIODE_Y, za ], [ DIODE_X, DIODE_Y, zc ], [ DIODE_X, face, zc ]].map( ( p ) => new Vector3( ...p ) );

		} );

		const taps = this._taps.map( ( p ) => p.map( ( q ) => new Vector3( ...q ) ) );
		return { points, cells, rails, taps, diodes };

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		if ( this.section ) this.section.update();
		return this;

	}

}

/** Each part that the cut opens, with the angle and spacing of its hatching. */
const HATCH = [[ 'frame', 45, 1.2 ], [ 'glass', - 45, 0.8 ], [ 'frontEva', 45, 0.4 ], [ 'backEva', 45, 0.4 ], [ 'backsheet', - 45, 0.4 ], [ 'bus', 45, 0.3 ],
	[ 'tray', - 45, 1.2 ], [ 'lid', 45, 1.2 ], [ 'rails', 45, 0.5 ], [ 'cables', 45, 1 ], [ 'connectors', - 45, 1.5 ], [ 'label', 45, 0.3 ]];

/**
 * Lets a part made with `inkedInstances` take a colour for each copy from its `instanceColor`, multiplying its own.
 *
 * @param {ShaderMaterial} material
 */
function tinted( material ) {

	material.onBeforeCompile = ( shader ) => {

		shader.vertexShader = shader.vertexShader.replace( 'varying vec3 vNormalV;', 'varying vec3 vNormalV;\nvarying vec3 vTint;' )
			.replace( 'vNormalV = normalize', '#ifdef USE_INSTANCING_COLOR\n\tvTint = instanceColor;\n#else\n\tvTint = vec3( 1.0 );\n#endif\n\tvNormalV = normalize' );
		shader.fragmentShader = shader.fragmentShader.replace( 'varying vec3 vNormalV;', 'varying vec3 vNormalV;\nvarying vec3 vTint;' )
			.replace( 'rgb = color * pow( shade, 2.2 );', 'rgb = color * vTint * pow( shade, 2.2 );' );

	};

	material.customProgramCacheKey = () => 'panel-tinted';

}

/**
 * Thins the outlines of a part made of very narrow pieces in step with how large those pieces are drawn, so that they are
 * inked only once they are a few pixels wide and never fill the figure with ink from afar, and leaves them out altogether while
 * `hidden` says that a layer lies over the part from where it is seen: outlines are drawn a little towards the eye so that they
 * win over their own faces, which would otherwise carry them through a sheet a fraction of a millimetre thick.
 *
 * @param {Mesh} mesh - Made with `inkedMesh` or `inkedInstances`.
 * @param {number} size - Width of its pieces, mm.
 * @param {function(boolean):boolean} [hidden] - Given whether the panel is seen from behind.
 */
function fine( mesh, size, hidden = () => false ) {

	const ratio = getStage().pixelRatio, outlines = [];
	for ( const child of mesh.children ) {

		const m = child.material;
		if ( m.uniforms && m.uniforms.width ) outlines.push( [ m.uniforms.width, m.uniforms.width.value ] );
		else if ( m.isLineMaterial ) outlines.push( [ m, m.linewidth, true ] );

	}

	const first = mesh.children.find( ( c ) => c.renderOrder < 0 ) || mesh;
	first.onBeforeRender = ( renderer, scene, camera ) => {

		renderer.getCurrentViewport( _viewport );
		const px = size * mesh.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[ 5 ] * _viewport.w / 2 / ratio;
		camera.getWorldDirection( _d );
		const e = mesh.matrixWorld.elements, back = e[ 4 ] * _d.x + e[ 5 ] * _d.y + e[ 6 ] * _d.z > 0;
		const k = hidden( back ) ? 0 : Math.min( 1, Math.max( 0, ( px - 1.5 ) / 3 ) );
		for ( const [ target, base, line ] of outlines ) {

			if ( line ) target.linewidth = base * k;
			else target.value = base * k;

		}

	};

}

const _d = /*@__PURE__*/ new Vector3(), _n = /*@__PURE__*/ new Vector3(), _p = /*@__PURE__*/ new Vector3(), _white = /*@__PURE__*/ new Color( 1, 1, 1 ), _tint = /*@__PURE__*/ new Color();
const _viewport = /*@__PURE__*/ new Vector4();

/** Radius of the ball around everything under `object` from `centre`, in the object's own coordinates. */
function radius( object, centre ) {

	let r = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || o.isInstancedMesh || ! o.geometry.attributes.position ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) r = Math.max( r, _p.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld ).distanceTo( centre ) );

	} );
	return r;

}
