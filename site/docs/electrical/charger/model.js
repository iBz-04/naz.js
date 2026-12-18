// The phone charger as a model: the Texas Instruments UCC28740EVM-525, a complete five volt USB charger on one board, with
// every part standing where the maker's assembly drawings put it, the copper under the board, the slot milled between the
// mains side and the output side, and a Europlug wired to its input and a USB plug in its socket. Lengths are millimetres,
// with the board lying in the XY plane, its parts towards +Z and its lower left corner, below the USB socket, at the
// origin. Each part is built to its maker's datasheet; what no datasheet gives is assumed and said so where it is built.
import { CatmullRomCurve3, Color, Group, LatheGeometry, Matrix4, Path, Shape, TubeGeometry, Vector2, Vector3 } from 'naz.js';
import { BoardModel, electronics, inkedMesh, lettering, parts, smoothstep } from 'naz.js/explain';

const { block, flatPack, fuse, loft, rectangle, sheetLead, chipResistor, chipCapacitor, powderChoke, dip } = electronics;
const { revolve, extrude, polygon, finish } = parts;
const TAU = Math.PI * 2;

/** Colours of the board and of the materials its parts are made of, by the names the part builders use. */
export const COLORS = {
	substrate: '#CDBF8E', mask: '#1F7A4D', pour: '#2A8C59', track: '#2F9862', pad: '#D6D8D7', silk: '#F3F4EF', solder: '#CDD0D2',
	terminal: '#4FA86A', black: '#2A2B2E', sleeve: '#5E3D2C', stripe: '#BDB6AA', rubber: '#26272A', red: '#C7362F', blue: '#2F78D6',
	insulBlue: '#2D4FB5', insulRed: '#C8372F', bobbin: '#232427', tape: '#EBCB4E', winding: '#D9AE3E', ferrite: '#3A3A3C', amber: '#C4943A',
	resistor: '#3F78C9', bred: '#C0392B', bviolet: '#7B4FA8', byellow: '#E7C536', bbrown: '#7A4A2A', bgreen: '#3E8F4C', bblack: '#202022',
	plug: '#ECEAE5', brown: '#7A4E2D', cord: '#E4E2DC', usb: '#2C2D30'
};

// --- construction helpers ------------------------------------------------------------------------------------------

/**
 * A round wire along a smooth curve through points.
 *
 * @param {Array<Array<number>>} points - [ x, y, z ] of each.
 * @param {number} radius
 * @param {Object} [o]
 * @param {number} [o.segments=48]
 * @param {number} [o.sides=10]
 * @return {BufferGeometry}
 */
export function wire( points, radius, { segments = 48, sides = 10 } = {} ) {

	const curve = new CatmullRomCurve3( points.map( ( p ) => new Vector3( ...p ) ), false, 'centripetal' );
	return finish( new TubeGeometry( curve, segments, radius, sides, false ), 70 );

}

/** Length of the smooth curve `wire` draws through points. */
export function wireLength( points ) {

	return new CatmullRomCurve3( points.map( ( p ) => new Vector3( ...p ) ), false, 'centripetal' ).getLength();

}

/** A solid of revolution about Z from a profile of [ radius, z ] pairs, optionally only a sector of it from `phi` over `span` radians. */
function lathe( profile, segments = 48, phi = 0, span = TAU ) {

	return finish( new LatheGeometry( profile.map( ( [ r, z ] ) => new Vector2( r, z ) ), segments, phi, span ).rotateX( Math.PI / 2 ) );

}

/** A round rod along Z. */
const rod = ( r, z0, z1, x = 0, y = 0 ) => electronics.rod( r, z0, z1, x, y );

/** Extrudes a profile drawn in the YZ plane along X, centred on x. */
function alongX( points, width, x = 0 ) {

	return extrude( polygon( points ), width ).applyMatrix4( new Matrix4().set( 0, 0, 1, x, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 ) );

}

/** Flat printing lying on a plane at height z. */
const print = ( text, { x = 0, y = 0, z, size, angle = 0, width = size * 0.12, align = 'center' } ) => lettering.ribbon( lettering.strokes( text, { x, y, size, angle, align } ), width, { z, round: 6 } );

/** A rounded profile for a disc of radius r and thickness t, from one face to the other, for `revolve` about Y. */
function discProfile( r, t, n = 10 ) {

	const out = [[ 0, - t / 2 ]];
	for ( let i = 0; i <= n; i ++ ) {

		const a = - Math.PI / 2 + Math.PI * i / n, c = Math.cos( a ), s = Math.sin( a );
		out.push( [ ( r - t / 2 ) + t / 2 * Math.sign( c ) * Math.abs( c ) ** 0.7, t / 2 * Math.sign( s ) * Math.abs( s ) ** 0.7 ] );

	}

	out.push( [ 0, t / 2 ] );
	return out;

}

/** A stadium-shaped hole from ( x0, y0 ) to ( x1, y1 ) of radius r, for a slot milled through the board. */
function stadium( x0, y0, x1, y1, r ) {

	const a = Math.atan2( y1 - y0, x1 - x0 ), p = new Path();
	p.absarc( x1, y1, r, a - Math.PI / 2, a + Math.PI / 2, false );
	p.absarc( x0, y0, r, a + Math.PI / 2, a + Math.PI * 1.5, false );
	p.closePath();
	return p;

}

/**
 * The leads of a moulded diode bent down its ends and folded under its body, along X.
 *
 * @param {number} length - Of the body.
 * @param {number} exit - Height at which the leads leave it.
 * @param {number} width - Of a lead.
 * @return {BufferGeometry}
 */
function foldedLeads( length, exit, width ) {

	const x = length / 2, t = 0.2, lead = sheetLead( [[ x - 0.3, exit ], [ x + 0.32, exit ], [ x + 0.32, t / 2 ], [ x - 0.9, t / 2 ]], t, width, 0.25 ).rotateX( Math.PI / 2 );
	return fuse( [ lead, lead.clone().rotateZ( Math.PI ) ] );

}

// --- the parts on top of the board ------------------------------------------------------------------------------------

/**
 * J1, the Phoenix Contact 1715721 screw terminal: two green polyamide clamps 5.08 mm apart, 10.16 mm wide, 9.8 mm deep and
 * 13.8 mm tall, with square solder pins 0.9 mm across and 3.5 mm long. Its pins run along X and its wire entries face -Y. The
 * shape of its side, the size of the wire entries and the wells over the screws are assumed from the family's drawing.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function terminal() {

	const w = 10.16, d = 4.9, h = 13.8, y0 = - 0.23, metal = [], hole = [];
	const body = alongX( [[ - d, 0.4 ], [ d, 0.4 ], [ d, h - 0.6 ], [ d - 0.6, h ], [ - 2.2, h ], [ - d, 10.4 ], [ - d, 8.9 ]].map( ( [ y, z ] ) => [ y + y0, z ] ), w );
	for ( const x of [ - 2.54, 2.54 ] ) {

		metal.push( block( 0.9, 0.9, - 3.5, 0.6, { x, y: y0 } ) );
		// the screw in its well, and the clamp seen through the wire entry
		hole.push( lettering.ribbon( [[ x, 1.2 + y0 ]], 3.4, { z: h + 0.01, round: 24 } ) );
		metal.push( electronics.rod( 1.25, h - 0.1, h + 0.07, x, 1.2 + y0 ) );
		hole.push( extrude( polygon( [[ x - 1.6, 3.2 ], [ x + 1.6, 3.2 ], [ x + 1.6, 6.6 ], [ x - 1.6, 6.6 ]] ), 0.02 ).rotateX( Math.PI / 2 ).translate( 0, - d + y0 - 0.01, 0 ) );
		metal.push( block( 2.6, 0.3, 3.1, 3.5, { x, y: - d + y0 + 0.3 } ) );

	}

	const ink = [ print( '-', { x: - 2.54, y: 1.2 + y0, z: h + 0.08, size: 2.2, width: 0.3 } ), print( '-', { x: 2.54, y: 1.2 + y0, z: h + 0.08, size: 2.2, width: 0.3 } ) ];
	ink.push( lettering.ribbon( [[ 0, - 2.2 + y0, 0, d - 0.6 + y0 ]], 0.14, { z: h + 0.015 } ) );
	return { terminal: body, metal: fuse( metal ), hole: fuse( hole ), ink: fuse( ink ) };

}

/**
 * F1, the Bel Fuse RST 2 time-lag fuse: a black box 8.35 by 4.0 by 7.7 mm on leads 5.08 mm apart, along X; the diameter of
 * its leads is assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function fuseBox() {

	return {
		black: block( 8.35, 4.0, 0.3, 7.7 + 0.3, { bevel: 0.3, corner: 0.6, steps: 4 } ),
		metal: fuse( [ rod( 0.3, - 3, 0.6, - 2.54 ), rod( 0.3, - 3, 0.6, 2.54 ) ] )
	};

}

/**
 * RT1, the Ametherm SL03 10001 inrush limiter: a black coated disc no more than 3.7 mm across and 3.5 mm thick on two leads
 * 2.5 mm apart, its face across Y. How high it stands is assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function thermistor() {

	const z = 4.2, disc = revolve( discProfile( 1.85, 3.2 ), 40 ).translate( 0, 0, z );
	return { black: disc, metal: fuse( [ wire( [[ - 1.25, 0, - 3 ], [ - 1.25, 0, 2.4 ], [ - 0.9, 0, z - 0.6 ]], 0.25 ), wire( [[ 1.25, 0, - 3 ], [ 1.25, 0, 2.4 ], [ 0.9, 0, z - 0.6 ]], 0.25 ) ] ) };

}

/**
 * L1, the Würth 7447462221 choke: a drum core 6 mm across and 8.5 mm tall in a black sleeve, marked 221, on leads 2.5 mm
 * apart along X.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function radialChoke() {

	const r = 3, h = 8.5;
	return {
		black: lathe( [[ 0, 0.9 ], [ r - 0.35, 0.9 ], [ r, 1.2 ], [ r, h - 0.45 ], [ r - 0.2, h - 0.12 ], [ r - 0.55, h ], [ 0, h ]], 56 ),
		ferrite: lathe( [[ 0, 0.3 ], [ r - 0.25, 0.3 ], [ r - 0.25, 0.95 ], [ 0, 0.95 ]], 48 ),
		metal: fuse( [ rod( 0.3, - 3, 0.5, - 1.25 ), rod( 0.3, - 3, 0.5, 1.25 ) ] ),
		mark: print( '221', { z: h + 0.01, size: 1.6 } )
	};

}

/**
 * C3 and C4, the United Chemi-Con EKXG401ELL6R8MJ16S: 6.8 microfarads at 400 volts in an aluminium can 10 mm across and
 * 16 mm tall under a brown sleeve, on leads 5.0 mm apart, its positive lead at +X. The pale stripe on the negative side is
 * measured from the photograph; the shape of the vent in the top is assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function bulkCap() {

	const r = 5, h = 16, z0 = 0.4, groove = [[ r, z0 + 1.3 ], [ r - 0.32, z0 + 1.55 ], [ r - 0.32, z0 + 1.85 ], [ r, z0 + 2.1 ]];
	const side = [[ 0, z0 + 0.45 ], [ r - 0.5, z0 + 0.45 ], [ r - 0.1, z0 + 0.55 ], [ r, z0 + 0.9 ], ...groove, [ r, h - 0.45 ], [ r - 0.12, h - 0.15 ], [ r - 0.45, h ], [ r - 0.75, h ], [ r - 0.75, h - 0.1 ], [ 0, h - 0.1 ]];
	const stripe = lathe( [[ r + 0.012, z0 + 2.3 ], [ r + 0.012, h - 0.6 ]], 12, Math.PI * 1.5 - 0.42, 0.84 );
	return {
		sleeve: lathe( side, 72 ),
		stripe,
		rubber: lathe( [[ 0, z0 ], [ r - 0.75, z0 ], [ r - 0.6, z0 + 0.5 ], [ 0, z0 + 0.5 ]], 48 ),
		aluminium: lathe( [[ 0, h - 0.12 ], [ r - 0.72, h - 0.12 ], [ r - 0.72, h - 0.03 ], [ 0, h - 0.03 ]], 64 ),
		ink: lettering.ribbon( [[ - 2.4, 0, 2.4, 0 ], [ 0, - 2.4, 0, 2.4 ]], 0.26, { z: h - 0.01 } ),
		metal: fuse( [ rod( 0.3, - 3, z0 + 0.1, - 2.5 ), rod( 0.3, - 3, z0 + 0.1, 2.5 ) ] )
	};

}

/**
 * C8 and C10, the Nichicon RNE0J271MDS1: 270 microfarads at 6.3 volts in a polymer can 5 mm across and 8 mm tall, on leads
 * 2.0 mm apart, its positive lead at +X. The red mark printed over half its top is measured from the photograph.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function polymerCap() {

	const r = 2.5, h = 8, z0 = 0.3, top = new Shape();
	top.absarc( 0, 0, r - 0.45, Math.PI / 2, Math.PI * 1.5, false );
	top.closePath();
	return {
		aluminium: lathe( [[ 0, z0 + 0.5 ], [ r - 0.1, z0 + 0.5 ], [ r, z0 + 0.7 ], [ r, z0 + 1.2 ], [ r - 0.25, z0 + 1.4 ], [ r - 0.25, z0 + 1.6 ], [ r, z0 + 1.8 ], [ r, h - 0.3 ], [ r - 0.1, h - 0.08 ], [ r - 0.35, h ], [ 0, h ]], 56 ),
		rubber: lathe( [[ 0, z0 ], [ r - 0.35, z0 ], [ r - 0.25, z0 + 0.55 ], [ 0, z0 + 0.55 ]], 40 ),
		red: extrude( top, 0.03, { curveSegments: 24 } ).translate( 0, 0, h + 0.02 ),
		metal: fuse( [ rod( 0.25, - 3, z0 + 0.1, - 1 ), rod( 0.25, - 3, z0 + 0.1, 1 ) ] )
	};

}

/**
 * R3 and R15, through-hole resistors lying along X on leads 10.16 mm apart, measured from the drawing. Their body, 6.3 mm
 * long and 2.4 mm across, and how high they lie are assumed; the colour bands follow from each value and tolerance.
 *
 * @param {Object} o
 * @param {Array<string>} o.bands - Colours of the five bands, from the end nearer -X.
 * @return {Object<string, BufferGeometry>}
 */
export function axialResistor( { bands } ) {

	const z = 1.65, half = 3.15, out = { metal: [] };
	const body = revolve( [[ 0, - half ], [ 0.95, - half ], [ 1.2, - half + 0.25 ], [ 1.22, - half + 1.25 ], [ 1.06, - half + 1.6 ], [ 1.06, half - 1.6 ], [ 1.22, half - 1.25 ], [ 1.2, half - 0.25 ], [ 0.95, half ], [ 0, half ]], 32 );
	out.resistor = body.rotateZ( - Math.PI / 2 ).translate( 0, 0, z );
	const at = [ - 2.35, - 1.6, - 0.85, - 0.1, 2.0 ];
	bands.forEach( ( color, i ) => {

		const x = at[ i ], r = Math.abs( x ) > 1.5 ? 1.24 : 1.08, ring = revolve( [[ r, x - 0.26 ], [ r, x + 0.26 ]], 32 ).rotateZ( - Math.PI / 2 ).translate( 0, 0, z );
		( out[ 'b' + color ] = out[ 'b' + color ] || [] ).push( ring );

	} );
	for ( const s of [ - 1, 1 ] ) out.metal.push( wire( [[ s * 5.08, 0, - 3 ], [ s * 5.08, 0, 0.6 ], [ s * 4.7, 0, z - 0.05 ], [ s * 3.6, 0, z ], [ s * 2.6, 0, z ]], 0.3, { segments: 24 } ) );
	for ( const k in out ) if ( Array.isArray( out[ k ] ) ) out[ k ] = fuse( out[ k ] );
	return out;

}

/**
 * JMP1 to JMP3, jumpers of 22 AWG tinned copper wire in PVC insulation, bridging the copper underneath them. The thickness
 * of the insulation and how high the wire arches are assumed.
 *
 * @param {Object} o
 * @param {number} o.span - Between the holes.
 * @param {string} o.color - 'blue' or 'red'.
 * @return {Object<string, BufferGeometry>}
 */
export function jumper( { span, color } ) {

	const s = span / 2, h = Math.min( 4, 1.6 + span * 0.14 ), r = 0.32, bare = wire( [[ - s, 0, - 2.6 ], [ - s, 0, h - 0.9 ], [ - s + 0.5, 0, h - 0.1 ], [ - s + 1.4, 0, h ], [ s - 1.4, 0, h ], [ s - 0.5, 0, h - 0.1 ], [ s, 0, h - 0.9 ], [ s, 0, - 2.6 ]], r, { segments: 64 } );
	const sleeve = wire( [[ - s + 0.75, 0, h - 0.05 ], [ - s + 1.4, 0, h ], [ s - 1.4, 0, h ], [ s - 0.75, 0, h - 0.05 ]], 0.68, { segments: 24, sides: 14 } );
	return { metal: bare, [ color === 'blue' ? 'insulBlue' : 'insulRed' ]: sleeve };

}

/**
 * Q1, the ST STU7NM60N MOSFET in its IPAK (TO-251) package standing on its three leads 2.25 mm apart along X: a body
 * 6.6 mm wide, 6.1 mm tall and 2.3 mm thick with its metal tab, 5.33 mm wide, on the +Y face, marked 7NM60N on the other.
 * How high it stands on its leads is assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function ipak() {

	const z0 = 4, h = 6.1, metal = [];
	const plastic = block( 6.6, 1.8, z0, z0 + h, { bevel: 0.12, y: - 0.25 } );
	metal.push( block( 5.33, 0.5, z0 + 0.4, z0 + h + 1.08, { y: 0.9, bevel: 0.05 } ) );
	for ( const x of [ - 2.25, 0, 2.25 ] ) metal.push( block( 0.75, 0.5, - 2.6, z0 + 0.2, { x, y: - 0.25 } ), block( 1.05, 0.5, z0 - 1.6, z0 + 0.2, { x, y: - 0.25 } ) );
	const mark = print( '7NM60N', { z: 0, size: 0.85 } ).rotateX( Math.PI / 2 ).translate( 0, - 1.16, z0 + h * 0.55 );
	return { black: plastic, metal: fuse( metal ), mark };

}

/** Where T1's two flying leads land, in its own coordinates: S beside it and F by the output capacitors. */
const LEAD_S = [ 7.575, - 3.795 ], LEAD_F = [ 14.225, - 15.695 ];

/** The paths of T1's flying leads, from where they leave the winding to the holes they are soldered into. */
export const FLYING_LEADS = {
	S: [[ 1.6, - 5.5, 7.6 ], [ 3.2, - 8.7, 10.8 ], [ 6.6, - 7.6, 11.4 ], [ 8.6, - 4.6, 7.2 ], [ LEAD_S[ 0 ], LEAD_S[ 1 ], 2.0 ], [ LEAD_S[ 0 ], LEAD_S[ 1 ], - 2.4 ]],
	F: [[ - 1.2, - 5.5, 6.4 ], [ 0.2, - 9.4, 11.8 ], [ 6.2, - 13.4, 12.6 ], [ 12.4, - 15.4, 8.6 ], [ LEAD_F[ 0 ], LEAD_F[ 1 ], 2.0 ], [ LEAD_F[ 0 ], LEAD_F[ 1 ], - 2.4 ]]
};

/**
 * T1, the Würth 7508111111 flyback transformer: 15.24 by 14.73 mm and 14.73 mm tall, ten square pins 0.51 mm across in two
 * rows of five 2.5 mm apart and 8.51 mm apart, pin 1 at +X in the +Y row, and its secondary on two flying leads 1.2 mm
 * across that leave the winding on the -Y side. Würth publishes the outline but not the inside, so the vertical bobbin, the
 * ferrite core in two E halves wrapped in yellow tape and the winding seen between the flanges are assumed, in the shape
 * the photograph shows.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function transformer() {

	const X = 15.24 / 2, Y = 14.73 / 2, top = 14.73, base = 0.5, metal = [];
	for ( let i = 0; i < 5; i ++ ) for ( const y of [ - 4.255, 4.255 ] ) metal.push( block( 0.51, 0.51, - 2.8, base + 0.5, { x: - 5 + 2.5 * i, y } ) );
	// the bobbin: a base carrying the pins, a flange on top, and the winding between them
	const bobbin = [ block( 12.6, 2 * Y, base, 3.0, { bevel: 0.3, corner: 0.5, steps: 3 } ), block( 12.4, 2 * Y - 0.8, 11.4, 12.2, { bevel: 0.15, corner: 0.6, steps: 3 } ) ];
	const ring = ( w, d, z ) => rectangle( w, d, z, 1.6, 6 );
	const winding = loft( [ ring( 8.8, 10.8, 3.0 ), ring( 9.4, 11.4, 3.4 ), ring( 9.4, 11.4, 11.0 ), ring( 8.8, 10.8, 11.4 ) ] );
	// the core: two E halves meeting in the middle, seen as a band over the top and down the outer legs, under its tape
	const band = ( outer, inner, depth, low ) => {

		const s = polygon( [[ - outer, low ], [ outer, low ], [ outer, top - ( X - outer ) ], [ - outer, top - ( X - outer ) ]] );
		s.holes.push( polygon( [[ - inner, 3.0 ], [ - inner, 12.2 ], [ inner, 12.2 ], [ inner, 3.0 ]] ) );
		return extrude( s, depth ).rotateX( Math.PI / 2 );

	};

	const leads = [ wire( FLYING_LEADS.S, 0.55, { segments: 64 } ), wire( FLYING_LEADS.F, 0.55, { segments: 72 } ) ];
	return {
		bobbin: fuse( bobbin ),
		winding,
		ferrite: band( X - 0.12, 5.3, 4.8, base + 0.1 ),
		tape: band( X, 5.18, 4.4, base + 0.25 ),
		metal: fuse( metal ),
		amber: fuse( leads ),
		ink: print( '7508111111', { z: top + 0.01, size: 1.25 } )
	};

}

/**
 * C6, the TDK CD70-B2GA101KYNS safety capacitor: a blue disc no more than 7 mm across and 4 mm thick on leads 0.6 mm across
 * and 10 mm apart along X. How high it stands is assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function yCap() {

	const z = 6.2, leads = [];
	for ( const s of [ - 1, 1 ] ) leads.push( wire( [[ s * 5, 0, - 2.6 ], [ s * 5, 0, 1.2 ], [ s * 4.2, 0, 2.3 ], [ s * 2.0, 0, 3.4 ], [ s * 1.6, 0, z - 2.2 ]], 0.3, { segments: 32 } ) );
	return { blue: revolve( discProfile( 3.4, 3.8 ), 48 ).translate( 0, 0, z ), metal: fuse( leads ) };

}

/**
 * U2, the Lite-On LTV-817A optocoupler: a DIP-4 body 4.6 by 6.5 by 3.5 mm, its pins 2.54 mm apart in rows 7.62 mm apart.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function opto() {

	return dip( { pins: 4, length: 4.6, width: 6.5, height: 3.5, row: 3.81, base: 0.5, tip: - 3.0 } );

}

/**
 * J2, the CnC Tech 1002-021-01000 USB-A socket standing upright: a nickel-plated shell 13.10 by 5.72 mm and 15.0 mm tall,
 * 14.50 mm over its flanges, with four pins whose places are measured from the drawing and a black insulator. The tongue's
 * place inside the shell and the shapes of the flanges and legs are assumed.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function usbSocket() {

	const w = 13.1 / 2, d = 5.72 / 2, t = 0.3, h = 15, outer = new Shape();
	rectangle( 2 * w, 2 * d, 0, 0.45, 4 ).forEach( ( [ x, y ], i ) => i === 0 ? outer.moveTo( x, y ) : outer.lineTo( x, y ) );
	outer.closePath();
	outer.holes.push( polygon( rectangle( 2 * ( w - t ), 2 * ( d - t ), 0, 0.2, 3 ).map( ( [ x, y ] ) => [ x, y ] ).reverse() ) );
	const steel = [ extrude( outer, h - 0.4 ).translate( 0, 0, ( h + 0.4 ) / 2 ) ];
	for ( const s of [ - 1, 1 ] ) steel.push( block( 0.7, 2.4, 0.4, 3.6, { x: s * ( w + 0.3 ), bevel: 0.05 } ), block( 2.4, 0.16, 10.2, 12.6, { x: s * 3.2, y: d + 0.04 } ) );
	const legs = [];
	for ( const s of [ - 1, 1 ] ) legs.push( block( 1.4, 0.4, - 2.8, 0.6, { x: s * 6.53, y: 1.34 } ) );
	for ( const x of [ - 3.5, - 1.0, 1.0, 3.5 ] ) legs.push( block( 0.6, 0.3, - 2.8, 1.0, { x, y: - 1.35 } ) );
	const gold = [];
	for ( const x of [ - 3.5, - 1.0, 1.0, 3.5 ] ) gold.push( block( 1.0, 0.06, Math.abs( x ) > 2 ? 6.2 : 7.0, 13.4, { x, y: - 0.03 } ) );
	return {
		steel: fuse( steel ),
		black: fuse( [ block( 2 * ( w - t ), 2 * ( d - t ), 0.4, 4.2 ), block( 11.0, 1.85, 4.2, 14.0, { y: 0.92, bevel: 0.15 } ) ] ),
		gold: fuse( gold ),
		metal: fuse( legs )
	};

}

/**
 * TP1 to TP6, brass test points standing up from the board; their shape and height are measured roughly from the photograph.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function testPoint() {

	return { gold: lathe( [[ 0, - 2.6 ], [ 0.5, - 2.6 ], [ 0.5, 0.05 ], [ 0.95, 0.05 ], [ 0.95, 0.9 ], [ 0.5, 1.2 ], [ 0.5, 8.6 ], [ 0.42, 8.95 ], [ 0, 9.05 ]], 20 ) };

}

// --- the parts under the board ------------------------------------------------------------------------------------------

/** An 0805 chip resistor, 2.0 by 1.25 mm, along X. */
export const chipR = ( o = {} ) => chipResistor( Object.assign( { length: 2.0, width: 1.25, height: 0.5 }, o ) );

/** An 0805 ceramic capacitor, 2.0 by 1.25 by 1.25 mm, along X. */
export const chipC = ( o = {} ) => chipCapacitor( Object.assign( { length: 2.0, width: 1.25, height: 1.25 }, o ) );

/**
 * U1, the TI UCC28740 in its SOIC-7 package: a body 4.90 by 3.91 mm and no more than 1.75 mm tall with leads 1.27 mm apart,
 * the place of pin 7 left empty.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function soic7() {

	const leads = [[ 0, - 1.905, 0.42 ], [ 0, 0.635, 0.42 ], [ 0, 1.905, 0.42 ], [ 2, - 1.905, 0.42 ], [ 2, - 0.635, 0.42 ], [ 2, 0.635, 0.42 ], [ 2, 1.905, 0.42 ]];
	return flatPack( { width: 4.9, depth: 3.91, height: 1.6, span: 6.0, foot: 0.8, thickness: 0.2, leads, dot: 0.35, dotAt: [ - 1.6, - 1.1 ] } );

}

/** D1 and U3, in the three-lead SOT-23 package 2.9 by 1.3 mm: two leads on the -Y side and one on the +Y side. */
export const sot23 = () => flatPack( { width: 2.9, depth: 1.3, height: 1.0, span: 2.4, foot: 0.45, thickness: 0.13, leads: [[ 2, - 0.95, 0.42 ], [ 2, 0.95, 0.42 ], [ 0, 0, 0.42 ]] } );

/**
 * D2, the Diodes Inc HD06 bridge rectifier in its MiniDIP package: a body 4.7 by 3.8 by 2.5 mm, the middle of the ranges its
 * datasheet gives, with four gull-wing leads 2.5 mm apart reaching 7.0 mm across.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function bridge() {

	return flatPack( { width: 4.7, depth: 3.8, height: 2.5, span: 7.0, foot: 1.0, thickness: 0.25, leads: [[ 0, - 1.25, 0.65 ], [ 0, 1.25, 0.65 ], [ 2, - 1.25, 0.65 ], [ 2, 1.25, 0.65 ]], dot: 0.3, dotAt: [ - 1.7, 1.2 ] } );

}

/**
 * A moulded diode with its leads folded under its ends and a band at its cathode end, -X.
 *
 * @param {number} length
 * @param {number} width
 * @param {number} height
 * @param {number} lead - Width of a lead.
 * @return {Object<string, BufferGeometry>}
 */
function mouldedDiode( length, width, height, lead ) {

	return {
		black: electronics.mouldedBody( { length, width, z0: 0.15, z1: height, parting: height * 0.52, draft: 0.12 } ),
		metal: foldedLeads( length, height * 0.52, lead ),
		mark: lettering.ribbon( [[ - length / 2 + 0.6, - width * 0.36, - length / 2 + 0.6, width * 0.36 ]], 0.45, { z: height + 0.01, round: 4 } )
	};

}

/** D4, the Vishay US1M fast diode in an SMA package, 4.3 by 2.67 by 2.1 mm. */
export const diodeSMA = () => mouldedDiode( 4.3, 2.67, 2.1, 1.45 );

/** D3, the Diodes Inc SMBJ120A clamp in an SMB package, 4.3 by 3.6 by 2.25 mm. */
export const diodeSMB = () => mouldedDiode( 4.3, 3.6, 2.25, 2.1 );

/**
 * D5 and D6, the Diodes Inc SBR10U45SP5 rectifiers in the PowerDI5 package: a flat body 5.37 by 3.97 by 1.10 mm, its two
 * anode leads 1.84 mm apart at -X and its wide cathode tab at +X, marked S10U45S.
 *
 * @return {Object<string, BufferGeometry>}
 */
export function powerDi5() {

	const metal = [ block( 1.3, 3.05, 0, 0.38, { x: 6.51 / 2 - 0.65 } ), block( 0.6, 0.89, 0, 0.38, { x: - 6.51 / 2 + 0.3, y: 0.92 } ), block( 0.6, 0.89, 0, 0.38, { x: - 6.51 / 2 + 0.3, y: - 0.92 } ) ];
	return { black: block( 5.37, 3.97, 0.02, 1.1, { bevel: 0.08 } ), metal: fuse( metal ), engraving: print( 'S10U45S', { z: 1.11, size: 0.62 } ) };

}

/** L2, the Coilcraft XAL4020-102 choke, 4.0 by 4.0 by 2.1 mm, its terminals at ±X. */
export const xal4020 = () => powderChoke( { width: 4.0, depth: 4.0, height: 2.1, lead: 3.0 } );


// --- the board, its copper and where each part stands ---------------------------------------------------------------
// Positions are measured from the maker's assembly drawings and copper plots at 23.45 px/mm (about 0.5 mm for the parts
// under the board); the copper is this model's own, routed between those pads on one layer as the board has it.
const LAYOUT = {
	outline: [ 0, 0, 49.5, 0, 49.5, 63.8, 0, 63.8 ],
	holes: [],
	slots: [
		[ 22.715, 31.2, 40.385, 31.2, 0.83 ],
		[ 17.42, 38.8, 17.42, 41.4, 0.77 ],
		[ 19.67, 38.8, 19.67, 41.4, 0.77 ],
		[ 16.72, 33.5, 16.72, 36, 0.77 ],
		[ 19.21, 33.5, 19.21, 36, 0.77 ]
	],
	pads: [
		[ 42.53, 50.91, 2.4, 2.4, 0, 1, 1.3, 2, 'LINE' ],
		[ 42.53, 45.84, 2.4, 2.4, 0, 0.12, 1.3, 2, 'NEUT' ],
		[ 40.53, 55.95, 1.96, 1.96, 0, 1, 0.96, 2, 'LINE' ],
		[ 45.61, 55.95, 1.96, 1.96, 0, 0.12, 0.96, 2, 'ACL' ],
		[ 33.42, 45.34, 1.9, 1.9, 0, 1, 0.9, 2, 'ACN' ],
		[ 35.92, 45.34, 1.9, 1.9, 0, 0.12, 0.9, 2, 'NEUT' ],
		[ 25.49, 47.69, 1.92, 1.92, 0, 0.12, 0.92, 2, 'BULK' ],
		[ 27.99, 47.69, 1.92, 1.92, 0, 1, 0.92, 2, 'RECT' ],
		[ 31.79, 56.27, 1.9, 1.9, 0, 1, 0.9, 2, 'RTN' ],
		[ 31.79, 51.27, 1.9, 1.9, 0, 0.12, 0.9, 2, 'RECT' ],
		[ 18.82, 53.71, 1.92, 1.92, 0, 1, 0.92, 2, 'PGND' ],
		[ 23.82, 53.71, 1.92, 1.92, 0, 0.12, 0.92, 2, 'BULK' ],
		[ 5.72, 50.07, 1.5, 1.5, 0, 0.12, 0.82, 2, 'PGND' ],
		[ 5.72, 39.91, 1.5, 1.5, 0, 1, 0.82, 2, 'VS' ],
		[ 13.97, 42.69, 2, 1.45, 0, 1, 0.9, 2, 'HV' ],
		[ 29.21, 42.69, 2, 1.45, 0, 1, 0.9, 2, 'BULK' ],
		[ 16.31, 39.82, 1.6, 1.6, 0, 0.12, 1, 2, 'GATE' ],
		[ 18.56, 39.82, 1.6, 1.6, 0, 1, 1, 2, 'SW' ],
		[ 20.81, 39.82, 1.6, 1.6, 0, 1, 1, 2, 'CS' ],
		[ 4.78, 35.97, 1.5, 1.5, 0, 1, 0.9, 2, 'COLL' ],
		[ 9.86, 35.97, 1.5, 1.5, 0, 1, 0.9, 2, 'VDD' ],
		[ 12.955, 34.91, 2.1, 2.1, 0, 1, 1.2, 2, 'AUX' ],
		[ 15.455, 34.91, 2.1, 2.1, 0, 1, 1.2, 2, 'PGND' ],
		[ 17.955, 34.91, 2.1, 2.1, 0, 1, 1.2, 2, 'SW' ],
		[ 20.455, 34.91, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 22.955, 34.91, 2.1, 2.1, 0, 0.12, 1.2, 2, 'BULK' ],
		[ 12.955, 26.4, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 15.455, 26.4, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 17.955, 26.4, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 20.455, 26.4, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 22.955, 26.4, 2.1, 2.1, 0, 1, 1.2, 2, '' ],
		[ 36.12, 34.33, 1.82, 1.82, 0, 1, 0.82, 2, 'BULK' ],
		[ 36.12, 24.46, 1.82, 1.82, 0, 1, 0.82, 2, 'SGND' ],
		[ 5.91, 25.71, 1.6, 1.6, 0, 0.12, 0.86, 2, 'LEDA' ],
		[ 8.45, 25.71, 1.6, 1.6, 0, 1, 0.86, 2, 'KATH' ],
		[ 8.45, 33.33, 1.6, 1.6, 0, 1, 0.86, 2, 'EMIT' ],
		[ 5.91, 33.33, 1.6, 1.6, 0, 1, 0.86, 2, 'COLL' ],
		[ 25.53, 26.86, 2.2, 2.2, 0, 1, 1.2, 2, 'FLA' ],
		[ 32.18, 14.96, 2.2, 2.2, 0, 1, 1.2, 2, 'SGND' ],
		[ 31.65, 18.96, 1.45, 1.45, 0, 0.12, 0.88, 2, 'VSEC' ],
		[ 33.65, 18.96, 1.45, 1.45, 0, 1, 0.88, 2, 'SGND' ],
		[ 24.36, 18.11, 1.45, 1.45, 0, 0.12, 0.85, 2, 'VOUT' ],
		[ 24.36, 16.11, 1.45, 1.45, 0, 1, 0.85, 2, 'SGND' ],
		[ 4.86, 16.83, 1.5, 1.5, 0, 0.12, 0.82, 2, 'LEDA' ],
		[ 15.02, 16.83, 1.5, 1.5, 0, 1, 0.82, 2, 'VOUT' ],
		[ 17.18, 20.74, 1.9, 1.9, 0, 1, 0.9, 2, 'R17J' ],
		[ 17.18, 15.66, 1.9, 1.9, 0, 1, 0.9, 2, 'SGND' ],
		[ 13.47, 53.69, 2.1, 2.1, 0, 1, 1.1, 2, 'PGND' ],
		[ 19.74, 17.9, 2.1, 2.1, 0, 1, 1.1, 2, 'VOUT' ],
		[ 14.56, 20.51, 2.1, 2.1, 0, 1, 1.1, 2, 'TP3N' ],
		[ 34.44, 13.09, 2.1, 2.1, 0, 1, 1.1, 2, 'SGND' ],
		[ 19.69, 6.61, 2.1, 2.1, 0, 1, 1.1, 2, 'VOUT' ],
		[ 26.13, 6.61, 2.1, 2.1, 0, 1, 1.1, 2, 'SGND' ],
		[ 19.57, 9.98, 1.6, 1.6, 0, 1, 0.96, 2, 'VOUT' ],
		[ 22.07, 9.98, 1.6, 1.6, 0, 1, 0.96, 2, '' ],
		[ 24.07, 9.98, 1.6, 1.6, 0, 1, 0.96, 2, '' ],
		[ 26.57, 9.98, 1.6, 1.6, 0, 1, 0.96, 2, 'SGND' ],
		[ 16.54, 12.67, 3.2, 3.2, 0, 1, 2.3, 2, 'SGND' ],
		[ 29.6, 12.67, 3.2, 3.2, 0, 1, 2.3, 2, 'SGND' ],
		[ 34.71, 53.94, 1.1, 1.6, 0, 0.25, 0, 2, 'RTN' ],
		[ 37.21, 53.94, 1.1, 1.6, 0, 0.25, 0, 2, 'ACL' ],
		[ 34.71, 47.74, 1.1, 1.6, 0, 0.25, 0, 2, 'ACN' ],
		[ 37.21, 47.74, 1.1, 1.6, 0, 0.25, 0, 2, 'RECT' ],
		[ 27.64, 56.47, 1, 1.25, 0, 0.25, 0, 2, 'PGND' ],
		[ 29.64, 56.47, 1, 1.25, 0, 0.25, 0, 2, 'RTN' ],
		[ 17.86, 49.93, 1.25, 1, 0, 0.25, 0, 2, 'CS' ],
		[ 17.86, 51.93, 1.25, 1, 0, 0.25, 0, 2, 'PGND' ],
		[ 20.24, 49.93, 1.25, 1, 0, 0.25, 0, 2, 'CS' ],
		[ 20.24, 51.93, 1.25, 1, 0, 0.25, 0, 2, 'PGND' ],
		[ 17.47, 48.02, 1, 1.25, 0, 0.25, 0, 2, 'CSP' ],
		[ 19.47, 48.02, 1, 1.25, 0, 0.25, 0, 2, 'CS' ],
		[ 15.56, 46.4, 1, 1.25, 0, 0.25, 0, 2, 'DRV' ],
		[ 17.56, 46.4, 1, 1.25, 0, 0.25, 0, 2, 'GATE' ],
		[ 8.64, 44.12, 1.55, 0.6, 0, 0.25, 0, 2, 'VDD' ],
		[ 8.64, 45.39, 1.55, 0.6, 0, 0.25, 0, 2, 'VS' ],
		[ 8.64, 46.66, 1.55, 0.6, 0, 0.25, 0, 2, 'FB' ],
		[ 8.64, 47.93, 1.55, 0.6, 0, 0.25, 0, 2, 'PGND' ],
		[ 14.04, 44.12, 1.55, 0.6, 0, 0.25, 0, 2, 'HV' ],
		[ 14.04, 46.66, 1.55, 0.6, 0, 0.25, 0, 2, 'DRV' ],
		[ 14.04, 47.93, 1.55, 0.6, 0, 0.25, 0, 2, 'CSP' ],
		[ 6.83, 46.24, 1.25, 1, 0, 0.25, 0, 2, 'FB' ],
		[ 6.83, 48.24, 1.25, 1, 0, 0.25, 0, 2, 'PGND' ],
		[ 3.79, 45.18, 1, 1.25, 0, 0.25, 0, 2, 'R6R7' ],
		[ 5.79, 45.18, 1, 1.25, 0, 0.25, 0, 2, 'FB' ],
		[ 5.53, 41.63, 1.25, 1, 0, 0.25, 0, 2, 'EMIT' ],
		[ 5.53, 43.63, 1.25, 1, 0, 0.25, 0, 2, 'R6R7' ],
		[ 3.86, 41.63, 1.25, 1, 0, 0.25, 0, 2, 'EMIT' ],
		[ 3.86, 43.63, 1.25, 1, 0, 0.25, 0, 2, 'R6R7' ],
		[ 7.22, 38.76, 1.25, 1, 0, 0.25, 0, 2, 'AUX' ],
		[ 7.22, 40.76, 1.25, 1, 0, 0.25, 0, 2, 'VS' ],
		[ 9.08, 42.15, 1, 1.25, 0, 0.25, 0, 2, 'VDD' ],
		[ 11.08, 42.15, 1, 1.25, 0, 0.25, 0, 2, 'PGND' ],
		[ 9.08, 40.06, 1, 1.25, 0, 0.25, 0, 2, 'VDD' ],
		[ 11.08, 40.06, 1, 1.25, 0, 0.25, 0, 2, 'PGND' ],
		[ 9.65, 37.45, 0.9, 0.8, 0, 0.25, 0, 2, '' ],
		[ 9.65, 39.35, 0.9, 0.8, 0, 0.25, 0, 2, 'VDD' ],
		[ 11.75, 38.4, 0.9, 0.8, 0, 0.25, 0, 2, 'R1D1' ],
		[ 13.12, 36.42, 1.25, 1, 0, 0.25, 0, 2, 'AUX' ],
		[ 13.12, 38.42, 1.25, 1, 0, 0.25, 0, 2, 'R1D1' ],
		[ 23.02, 37.06, 1.8, 1.15, 0, 0.25, 0, 2, 'SW' ],
		[ 23.02, 40.06, 1.8, 1.15, 0, 0.25, 0, 2, 'CLA' ],
		[ 25.84, 39.65, 1.5, 1.7, 0, 0.25, 0, 2, 'CLA' ],
		[ 29.84, 39.65, 1.5, 1.7, 0, 0.25, 0, 2, 'CLK' ],
		[ 25.95, 35.73, 1.6, 2.3, 0, 0.25, 0, 2, 'BULK' ],
		[ 30.25, 35.73, 1.6, 2.3, 0, 0.25, 0, 2, 'CLK' ],
		[ 27.72, 29.52, 1, 0.9, 0, 0.25, 0, 2, 'FLA' ],
		[ 27.72, 27.62, 1, 0.9, 0, 0.25, 0, 2, 'FLA' ],
		[ 31.2, 28.57, 3.5, 3.3, 0, 0.12, 0, 2, 'VSEC' ],
		[ 27.72, 25.18, 1, 0.9, 0, 0.25, 0, 2, 'FLA' ],
		[ 27.72, 23.28, 1, 0.9, 0, 0.25, 0, 2, 'FLA' ],
		[ 31.2, 24.23, 3.5, 3.3, 0, 0.12, 0, 2, 'VSEC' ],
		[ 31.67, 21.55, 1, 1.25, 0, 0.25, 0, 2, 'VSEC' ],
		[ 33.67, 21.55, 1, 1.25, 0, 0.25, 0, 2, 'SGND' ],
		[ 28.1, 20.25, 3.4, 1, 0, 0.25, 0, 2, 'VSEC' ],
		[ 28.1, 17.19, 3.4, 1, 0, 0.25, 0, 2, 'VOUT' ],
		[ 19.64, 21.27, 1.25, 1, 0, 0.25, 0, 2, 'R17J' ],
		[ 19.64, 23.27, 1.25, 1, 0, 0.25, 0, 2, 'ANODE' ],
		[ 7.87, 23.8, 0.9, 0.8, 0, 0.25, 0, 2, 'KATH' ],
		[ 9.97, 24.75, 0.9, 0.8, 0, 0.25, 0, 2, 'ANODE' ],
		[ 9.97, 22.85, 0.9, 0.8, 0, 0.25, 0, 2, 'REF' ],
		[ 8.02, 19.9, 0.95, 0.8, 0, 0.25, 0, 2, 'LEDA' ],
		[ 8.02, 21.5, 0.95, 0.8, 0, 0.25, 0, 2, 'KATH' ],
		[ 9.62, 19.9, 0.95, 0.8, 0, 0.25, 0, 2, 'SGND' ],
		[ 9.62, 21.5, 0.95, 0.8, 0, 0.25, 0, 2, 'KATH' ],
		[ 11.22, 19.9, 0.95, 0.8, 0, 0.25, 0, 2, 'REF' ],
		[ 11.22, 21.5, 0.95, 0.8, 0, 0.25, 0, 2, 'KATH' ],
		[ 15.73, 18.67, 1, 1.25, 0, 0.25, 0, 2, 'TP3N' ],
		[ 17.73, 18.67, 1, 1.25, 0, 0.25, 0, 2, 'VOUT' ],
		[ 12.04, 18.5, 1, 1.25, 0, 0.25, 0, 2, 'REF' ],
		[ 14.04, 18.5, 1, 1.25, 0, 0.25, 0, 2, 'TP3N' ],
		[ 12.7, 14.93, 1.25, 1, 0, 0.25, 0, 2, 'SGND' ],
		[ 12.7, 16.93, 1.25, 1, 0, 0.25, 0, 2, 'REF' ],
		[ 22.24, 12.05, 1, 1.25, 0, 0.25, 0, 2, 'VOUT' ],
		[ 24.24, 12.05, 1, 1.25, 0, 0.25, 0, 2, 'SGND' ],
		[ 22.03, 6.8, 1, 1.25, 0, 0.25, 0, 2, 'VOUT' ],
		[ 24.03, 6.8, 1, 1.25, 0, 0.25, 0, 2, 'SGND' ]
	],
	vias: [],
	tracks: {
		top: [],
		bottom: [
			[ 'LINE', 1.5, 42.53, 50.91, 40.53, 53.2, 40.53, 55.95 ],
			[ 'ACL', 1.5, 45.61, 55.95, 45.61, 57.6, 44.5, 58.7, 38.4, 58.7, 37.21, 57.5, 37.21, 53.94 ],
			[ 'NEUT', 1.5, 42.53, 45.84, 41.4, 44.4, 37, 44.4, 35.92, 45.34 ],
			[ 'ACN', 1.2, 33.42, 45.34, 34.71, 47.74 ],
			[ 'RECT', 1.2, 37.21, 47.74, 37.21, 49, 35.9, 50.6, 31.79, 51.27 ],
			[ 'RECT', 1.5, 31.79, 51.27, 29.4, 48.9, 27.99, 47.69 ],
			[ 'RTN', 1.5, 34.71, 53.94, 32.9, 55.6, 31.79, 56.27, 29.64, 56.47 ],
			[ 'BULK', 1.5, 23.82, 53.71, 24.5, 52.6, 24.5, 48.7, 25.49, 47.69 ],
			[ 'BULK', 1.5, 25.49, 47.69, 26.6, 45.6, 28.5, 43.4, 29.21, 42.69 ],
			[ 'BULK', 1.5, 29.21, 42.69, 32.3, 41.4, 32.3, 35.2, 33.4, 34, 34.6, 32.6 ],
			[ 'BULK', 1.5, 22.955, 34.91, 24.4, 32.6, 36.12, 32.6, 36.12, 34.33 ],
			[ 'BULK', 1.2, 25.95, 35.73, 25.95, 32.6 ],
			[ 'PGND', 1, 27.64, 56.47, 26.6, 57.5, 20, 57.5, 18.82, 56.3, 18.82, 53.71 ],
			[ 'PGND', 1, 18.82, 53.71, 13.47, 53.69, 9.3, 53.69, 5.72, 50.07 ],
			[ 'PGND', 0.8, 17.86, 51.93, 17.86, 52.5, 20.24, 52.5, 20.24, 51.93 ],
			[ 'PGND', 0.8, 18.82, 52.5, 18.82, 53.71 ],
			[ 'PGND', 0.6, 5.72, 50.07, 6.83, 48.24, 8.64, 47.93, 11.34, 47.93, 11.34, 40.06, 11.08, 40.06 ],
			[ 'PGND', 0.6, 15.455, 34.91, 15.455, 36.4, 14.6, 37.3, 14.6, 41, 11.34, 41 ],
			[ 'PGND', 0.6, 11.08, 42.15, 11.34, 42.15 ],
			[ 'HV', 0.5, 13.97, 42.69, 14.04, 44.12 ],
			[ 'CSP', 0.45, 14.04, 47.93, 17.47, 48.02 ],
			[ 'DRV', 0.45, 14.04, 46.66, 15.56, 46.4 ],
			[ 'GATE', 0.5, 17.56, 46.4, 16.31, 45.2, 16.31, 39.82 ],
			[ 'CS', 1, 20.81, 39.82, 20.81, 46.9, 20.24, 47.5, 20.24, 49.93 ],
			[ 'CS', 0.6, 19.47, 48.02, 20.24, 48.02 ],
			[ 'CS', 0.8, 17.86, 49.93, 20.24, 49.93 ],
			[ 'SW', 0.8, 18.56, 39.82, 18.56, 37.4, 17.955, 36.8, 17.955, 34.91 ],
			[ 'SW', 0.8, 18.56, 37.4, 22.2, 37.4, 23.02, 37.06 ],
			[ 'CLA', 0.8, 23.02, 40.06, 25.84, 39.65 ],
			[ 'CLK', 0.8, 29.84, 39.65, 30.25, 35.73 ],
			[ 'AUX', 0.3, 7.22, 38.76, 7.22, 35.4, 7.6, 34.65, 12.3, 34.65 ],
			[ 'AUX', 0.5, 13.12, 36.42, 12.955, 34.91 ],
			[ 'R1D1', 0.45, 13.12, 38.42, 11.75, 38.4 ],
			[ 'VDD', 0.4, 9.86, 35.97, 8.5, 36.9, 8.5, 39.4, 9.08, 40.06, 9.08, 42.15, 8.64, 44.12 ],
			[ 'VDD', 0.4, 9.08, 40.06, 9.65, 39.35 ],
			[ 'VS', 0.45, 5.72, 39.91, 7.22, 40.76, 7, 41.3, 7, 44.6, 7.4, 45.15, 8.64, 45.15, 8.64, 45.39 ],
			[ 'FB', 0.45, 8.64, 46.66, 6.83, 46.32 ],
			[ 'FB', 0.45, 6.83, 46.24, 5.85, 46.24, 5.79, 45.18 ],
			[ 'R6R7', 0.45, 3.79, 45.18, 3.86, 43.63, 5.53, 43.63 ],
			[ 'EMIT', 0.45, 5.53, 41.63, 3.86, 41.63, 2.4, 40.6, 2.4, 32.2, 3, 31.6, 7.9, 31.6, 8.45, 32.2, 8.45, 33.33 ],
			[ 'COLL', 0.5, 4.78, 35.97, 5.91, 33.33 ],
			[ 'FLA', 2, 25.53, 26.86, 27.72, 26.86 ],
			[ 'FLA', 1.4, 27.72, 29.52, 27.72, 23.28 ],
			[ 'VSEC', 2, 31.2, 28.57, 31.2, 20.2 ],
			[ 'VSEC', 1, 31.2, 20.2, 31.65, 18.96 ],
			[ 'VSEC', 1.2, 31.2, 21, 29.8, 20.25, 28.1, 20.25 ],
			[ 'VOUT', 1.2, 28.1, 17.19, 27, 18.11, 24.36, 18.11 ],
			[ 'VOUT', 1.2, 24.36, 18.11, 19.74, 17.9 ],
			[ 'VOUT', 0.6, 19.74, 17.9, 17.73, 18.67 ],
			[ 'VOUT', 0.5, 19.74, 17.9, 18.6, 17.25, 15.6, 17.25, 15.02, 16.83 ],
			[ 'VOUT', 1.6, 19.74, 17.9, 20.5, 16.4, 20.5, 13, 22.24, 12.05 ],
			[ 'VOUT', 1.6, 20.5, 13, 19.57, 11.2, 19.57, 9.98, 19.69, 6.61, 22.03, 6.8 ],
			[ 'TP3N', 0.45, 15.73, 18.67, 14.04, 18.5 ],
			[ 'TP3N', 0.45, 14.56, 20.51, 14.9, 18.6 ],
			[ 'REF', 0.4, 9.97, 22.85, 12.3, 22.85, 12.3, 19.9, 12.04, 18.5 ],
			[ 'REF', 0.4, 11.22, 19.9, 12.3, 19.9 ],
			[ 'REF', 0.4, 12.04, 18.5, 12.7, 16.93 ],
			[ 'KATH', 0.4, 7.87, 23.8, 8.45, 25.71 ],
			[ 'KATH', 0.4, 7.87, 23.8, 8.02, 21.5, 11.22, 21.5 ],
			[ 'LEDA', 0.45, 5.91, 25.71, 5.2, 24.8, 5.2, 17.6, 4.86, 16.83 ],
			[ 'LEDA', 0.45, 8.02, 19.9, 5.2, 19.9 ],
			[ 'ANODE', 0.4, 9.97, 24.75, 19, 24.75, 19.64, 23.27 ],
			[ 'R17J', 0.45, 19.64, 21.27, 17.18, 20.74 ]
		]
	},
	pour: {
		top: [],
		bottom: [
			[ 'SGND', [ 0.8, 0.8, 48.7, 0.8, 48.7, 30.575, 25, 30.575, 25, 29.3, 0.8, 29.3 ]]
		]
	},
	lines: [
		[ 0.3, 2.04, 8.12, 39.46, 8.12, 39.46, 59.08, 2.04, 59.08, 2.04, 8.12 ],
		[ 0.2, 26.57, 53.71, 26.525, 54.395, 26.391, 55.069, 26.17, 55.719, 25.867, 56.335, 25.485, 56.906, 25.032, 57.422, 24.516, 57.875, 23.945, 58.257, 23.329, 58.56, 22.679, 58.781, 22.005, 58.915, 21.32, 58.96, 20.635, 58.915, 19.961, 58.781, 19.311, 58.56, 18.695, 58.257, 18.124, 57.875, 17.608, 57.422, 17.155, 56.906, 16.773, 56.335, 16.47, 55.719, 16.249, 55.069, 16.115, 54.395, 16.07, 53.71, 16.115, 53.025, 16.249, 52.351, 16.47, 51.701, 16.773, 51.085, 17.155, 50.514, 17.608, 49.998, 18.124, 49.545, 18.695, 49.163, 19.311, 48.86, 19.961, 48.639, 20.635, 48.505, 21.32, 48.46, 22.005, 48.505, 22.679, 48.639, 23.329, 48.86, 23.945, 49.163, 24.516, 49.545, 25.032, 49.998, 25.485, 50.514, 25.867, 51.085, 26.17, 51.701, 26.391, 52.351, 26.525, 53.025, 26.57, 53.71 ],
		[ 0.2, 37.04, 53.77, 36.995, 54.455, 36.861, 55.129, 36.64, 55.779, 36.337, 56.395, 35.955, 56.966, 35.502, 57.482, 34.986, 57.935, 34.415, 58.317, 33.799, 58.62, 33.149, 58.841, 32.475, 58.975, 31.79, 59.02, 31.105, 58.975, 30.431, 58.841, 29.781, 58.62, 29.165, 58.317, 28.594, 57.935, 28.078, 57.482, 27.625, 56.966, 27.243, 56.395, 26.94, 55.779, 26.719, 55.129, 26.585, 54.455, 26.54, 53.77, 26.585, 53.085, 26.719, 52.411, 26.94, 51.761, 27.243, 51.145, 27.625, 50.574, 28.078, 50.058, 28.594, 49.605, 29.165, 49.223, 29.781, 48.92, 30.431, 48.699, 31.105, 48.565, 31.79, 48.52, 32.475, 48.565, 33.149, 48.699, 33.799, 48.92, 34.415, 49.223, 34.986, 49.605, 35.502, 50.058, 35.955, 50.574, 36.337, 51.145, 36.64, 51.761, 36.861, 52.411, 36.995, 53.085, 37.04, 53.77 ],
		[ 0.2, 35.35, 18.96, 35.327, 19.312, 35.258, 19.659, 35.144, 19.993, 34.988, 20.31, 34.792, 20.604, 34.559, 20.869, 34.294, 21.102, 34, 21.298, 33.683, 21.454, 33.349, 21.568, 33.002, 21.637, 32.65, 21.66, 32.298, 21.637, 31.951, 21.568, 31.617, 21.454, 31.3, 21.298, 31.006, 21.102, 30.741, 20.869, 30.508, 20.604, 30.312, 20.31, 30.156, 19.993, 30.042, 19.659, 29.973, 19.312, 29.95, 18.96, 29.973, 18.608, 30.042, 18.261, 30.156, 17.927, 30.312, 17.61, 30.508, 17.316, 30.741, 17.051, 31.006, 16.818, 31.3, 16.622, 31.617, 16.466, 31.951, 16.352, 32.298, 16.283, 32.65, 16.26, 33.002, 16.283, 33.349, 16.352, 33.683, 16.466, 34, 16.622, 34.294, 16.818, 34.559, 17.051, 34.792, 17.316, 34.988, 17.61, 35.144, 17.927, 35.258, 18.261, 35.327, 18.608, 35.35, 18.96 ],
		[ 0.2, 27.06, 17.11, 27.037, 17.462, 26.968, 17.809, 26.854, 18.143, 26.698, 18.46, 26.502, 18.754, 26.269, 19.019, 26.004, 19.252, 25.71, 19.448, 25.393, 19.604, 25.059, 19.718, 24.712, 19.787, 24.36, 19.81, 24.008, 19.787, 23.661, 19.718, 23.327, 19.604, 23.01, 19.448, 22.716, 19.252, 22.451, 19.019, 22.218, 18.754, 22.022, 18.46, 21.866, 18.143, 21.752, 17.809, 21.683, 17.462, 21.66, 17.11, 21.683, 16.758, 21.752, 16.411, 21.866, 16.077, 22.022, 15.76, 22.218, 15.466, 22.451, 15.201, 22.716, 14.968, 23.01, 14.772, 23.327, 14.616, 23.661, 14.502, 24.008, 14.433, 24.36, 14.41, 24.712, 14.433, 25.059, 14.502, 25.393, 14.616, 25.71, 14.772, 26.004, 14.968, 26.269, 15.201, 26.502, 15.466, 26.698, 15.76, 26.854, 16.077, 26.968, 16.411, 27.037, 16.758, 27.06, 17.11 ],
		[ 0.2, 29.89, 47.69, 29.863, 48.101, 29.783, 48.505, 29.65, 48.895, 29.468, 49.265, 29.239, 49.608, 28.967, 49.917, 28.658, 50.189, 28.315, 50.418, 27.945, 50.6, 27.555, 50.733, 27.151, 50.813, 26.74, 50.84, 26.329, 50.813, 25.925, 50.733, 25.535, 50.6, 25.165, 50.418, 24.822, 50.189, 24.513, 49.917, 24.241, 49.608, 24.012, 49.265, 23.83, 48.895, 23.697, 48.505, 23.617, 48.101, 23.59, 47.69, 23.617, 47.279, 23.697, 46.875, 23.83, 46.485, 24.012, 46.115, 24.241, 45.772, 24.513, 45.463, 24.822, 45.191, 25.165, 44.962, 25.535, 44.78, 25.925, 44.647, 26.329, 44.567, 26.74, 44.54, 27.151, 44.567, 27.555, 44.647, 27.945, 44.78, 28.315, 44.962, 28.658, 45.191, 28.967, 45.463, 29.239, 45.772, 29.468, 46.115, 29.65, 46.485, 29.783, 46.875, 29.863, 47.279, 29.89, 47.69 ],
		[ 0.2, 38.85, 53.8, 47.3, 53.8, 47.3, 58.1, 38.85, 58.1, 38.85, 53.8 ],
		[ 0.2, 37.2, 43.2, 47.4, 43.2, 47.4, 53.85, 37.2, 53.85, 37.2, 43.2 ],
		[ 0.2, 4.6, 41.6, 6.85, 41.6, 6.85, 48.4, 4.6, 48.4, 4.6, 41.6 ],
		[ 0.2, 6.6, 15.7, 13.3, 15.7, 13.3, 17.95, 6.6, 17.95, 6.6, 15.7 ],
		[ 0.2, 10.34, 23.29, 25.58, 23.29, 25.58, 38.02, 10.34, 38.02, 10.34, 23.29 ],
		[ 0.2, 4.7, 25.5, 4.7, 33.6 ],
		[ 0.2, 9.7, 25.5, 9.7, 33.6 ],
		[ 0.2, 15.9, 8.2, 15.9, 10.8 ],
		[ 0.2, 30.4, 8.2, 30.4, 10.8 ],
		[ 0.2, 18, 14, 28.1, 14 ],
		[ 0.3, 26.9, 35.783, 32.5, 35.783, 29.7, 40.633, 26.9, 35.783 ],
		[ 0.25, 29.9, 39.4, 29.3, 37.3, 30.2, 37.4, 29.5, 35.6 ],
		[ 0.3, 39.95, 34.755, 45.65, 34.755, 42.8, 39.691, 39.95, 34.755 ],
		[ 0.18, 41.3, 35.9, 41.5, 36.5, 41.3, 37.1 ],
		[ 0.18, 41.9, 35.9, 42.1, 36.5, 41.9, 37.1 ],
		[ 0.18, 42.5, 35.9, 42.7, 36.5, 42.5, 37.1 ],
		[ 0.25, 40.6, 35.4, 45, 35.4 ]
	],
	linesUnder: [
		[ 0.3, 40.8, 35.683, 46.4, 35.683, 43.6, 40.533, 40.8, 35.683 ],
		[ 0.25, 43.8, 39.3, 43.2, 37.2, 44.1, 37.3, 43.4, 35.5 ]
	],
	texts: [
		[ 'UCC28740EVM-525', 22.6, 61.6, 1.15, 0, 'left' ],
		[ 'Rev.A', 48.4, 61.6, 1.15, 0, 'right' ],
		[ 'PWR525', 48.4, 60, 1.15, 0, 'right' ],
		[ 'C4', 15.9, 57.7, 1.2 ],
		[ 'C3', 35.6, 48.6, 1.2 ],
		[ 'F1', 37.6, 57.4, 1.2 ],
		[ 'J1', 46.4, 41.6, 1.2 ],
		[ 'L1', 30.6, 46.6, 1.2 ],
		[ 'RT1', 34.7, 42.7, 1.2 ],
		[ 'TP1', 13.2, 51.8, 1.2 ],
		[ 'R3', 8.3, 45, 1.2 ],
		[ 'JMP1', 23.9, 44.6, 1.2 ],
		[ 'Q1', 13.4, 39.7, 1.2 ],
		[ 'JMP2', 7.3, 38.2, 1.2 ],
		[ 'U2', 3.4, 31.4, 1.2 ],
		[ 'T1', 26.4, 29.6, 1.2 ],
		[ 'C6', 33.2, 29.4, 1.2 ],
		[ 'JMP3', 17.6, 23.6, 1.2 ],
		[ 'TP3', 11.7, 20.2, 1.2 ],
		[ 'TP2', 20.6, 20.1, 1.2 ],
		[ 'C10', 24.4, 21, 1.2 ],
		[ 'C8', 33.6, 22, 1.2 ],
		[ 'R15', 9.9, 14.6, 1.2 ],
		[ 'TP4', 37, 12.3, 1.2 ],
		[ 'J2', 32, 9.4, 1.2 ],
		[ 'TP5', 17, 6, 1.1 ],
		[ '+VOUT', 17.2, 4.2, 1.1 ],
		[ 'TP6', 29, 6, 1.1 ],
		[ '-VOUT', 29, 4.2, 1.1 ],
		[ 'DANGER HIGH VOLTAGE', 42.6, 21.4, 1.5, 90 ],
		[ '+', 27.2, 57.7, 1.2 ],
		[ '+', 34.2, 50.2, 1.2 ],
		[ '+', 30, 20.9, 1.2 ],
		[ '+', 26.3, 19.6, 1.2 ]
	],
	under: [
		[ 'LINE', 47.2, 53.4, 1.5, 90 ],
		[ 'NEUTRAL', 47.2, 43.4, 1.5, 90 ],
		[ 'DANGER HIGH VOLTAGE', 41.6, 21, 1.5, 90 ]
	],
	parts: [
		[ 'J1', terminal, 42.3, 48.375, 90 ],
		[ 'F1', fuseBox, 43.07, 55.95, 0 ],
		[ 'RT1', thermistor, 34.67, 45.34, 0 ],
		[ 'L1', radialChoke, 26.74, 47.69, 0 ],
		[ 'C3', bulkCap, 31.79, 53.77, - 90 ],
		[ 'C4', bulkCap, 21.32, 53.71, 0 ],
		[ 'R3', axialResistor, 5.72, 44.99, 90, { bands: [ 'red', 'violet', 'yellow', 'red', 'brown' ] } ],
		[ 'JMP1', jumper, 21.59, 42.69, 0, { span: 15.24, color: 'blue' } ],
		[ 'Q1', ipak, 18.56, 39.82, 0 ],
		[ 'JMP2', jumper, 7.32, 35.97, 0, { span: 5.08, color: 'red' } ],
		[ 'T1', transformer, 17.955, 30.655, 0 ],
		[ 'C6', yCap, 36.12, 29.395, 90 ],
		[ 'U2', opto, 7.18, 29.52, 0 ],
		[ 'C8', polymerCap, 32.65, 18.96, 0 ],
		[ 'C10', polymerCap, 24.36, 17.11, - 90 ],
		[ 'R15', axialResistor, 9.94, 16.83, 0, { bands: [ 'brown', 'green', 'black', 'brown', 'brown' ] } ],
		[ 'JMP3', jumper, 17.18, 18.2, 90, { span: 5.08, color: 'red' } ],
		[ 'TP1', testPoint, 13.47, 53.69, 0 ],
		[ 'TP2', testPoint, 19.74, 17.9, 0 ],
		[ 'TP3', testPoint, 14.56, 20.51, 0 ],
		[ 'TP4', testPoint, 34.44, 13.09, 0 ],
		[ 'TP5', testPoint, 19.69, 6.61, 0 ],
		[ 'TP6', testPoint, 26.13, 6.61, 0 ],
		[ 'J2', usbSocket, 23.07, 11.33, 0 ],
		[ 'D2', bridge, 35.96, 50.84, 0, undefined, 'under' ],
		[ 'R5', chipR, 28.64, 56.47, 0, { text: '000' }, 'under' ],
		[ 'R10', chipR, 17.86, 50.93, 90, undefined, 'under' ],
		[ 'R11', chipR, 20.24, 50.93, 90, undefined, 'under' ],
		[ 'R9', chipR, 18.47, 48.02, 0, undefined, 'under' ],
		[ 'R8', chipR, 16.56, 46.4, 0, { text: '000' }, 'under' ],
		[ 'U1', soic7, 11.34, 46.025, 90, undefined, 'under' ],
		[ 'R4', chipR, 6.83, 47.24, 90, undefined, 'under' ],
		[ 'R6', chipR, 4.79, 45.18, 0, { text: '000' }, 'under' ],
		[ 'C5', chipC, 5.53, 42.63, 90, undefined, 'under' ],
		[ 'R7', chipR, 3.86, 42.63, 90, undefined, 'under' ],
		[ 'R2', chipR, 7.22, 39.76, 90, undefined, 'under' ],
		[ 'C1', chipC, 10.08, 42.15, 0, undefined, 'under' ],
		[ 'C2', chipC, 10.08, 40.06, 0, undefined, 'under' ],
		[ 'D1', sot23, 10.7, 38.4, 90, undefined, 'under' ],
		[ 'R1', chipR, 13.12, 37.42, 90, undefined, 'under' ],
		[ 'R12', chipR, 23.02, 38.56, 90, { length: 3.2, width: 1.6, height: 0.55, text: '49R9' }, 'under' ],
		[ 'D4', diodeSMA, 27.84, 39.65, 0, undefined, 'under' ],
		[ 'D3', diodeSMB, 28.1, 35.73, 0, undefined, 'under' ],
		[ 'D5', powerDi5, 29.9, 28.57, 0, undefined, 'under' ],
		[ 'D6', powerDi5, 29.9, 24.23, 0, undefined, 'under' ],
		[ 'C7', chipC, 32.67, 21.55, 0, undefined, 'under' ],
		[ 'L2', xal4020, 28.1, 18.72, 90, undefined, 'under' ],
		[ 'R17', chipR, 19.64, 22.27, 90, { text: '000' }, 'under' ],
		[ 'U3', sot23, 8.92, 23.8, - 90, undefined, 'under' ],
		[ 'R16', chipR, 8.02, 20.7, 90, { length: 1.6, width: 0.8, height: 0.45 }, 'under' ],
		[ 'C11', chipC, 9.62, 20.7, 90, { length: 1.6, width: 0.8, height: 0.8 }, 'under' ],
		[ 'C13', chipC, 11.22, 20.7, 90, { length: 1.6, width: 0.8, height: 0.8 }, 'under' ],
		[ 'R21', chipR, 16.73, 18.67, 0, { text: '49R9' }, 'under' ],
		[ 'R19', chipR, 13.04, 18.5, 0, undefined, 'under' ],
		[ 'R20', chipR, 12.7, 15.93, 90, undefined, 'under' ],
		[ 'C14', chipC, 23.24, 12.05, 0, undefined, 'under' ],
		[ 'C15', chipC, 23.03, 6.8, 0, undefined, 'under' ]
	]
};

/** The holes each part's pins go through or the pads they are soldered to: [ x, y, net ] in board millimetres. */
const PINS = {
	J1: [[ 42.53, 50.91, 'LINE' ], [ 42.53, 45.84, 'NEUT' ]],
	F1: [[ 40.53, 55.95, 'LINE' ], [ 45.61, 55.95, 'ACL' ]],
	RT1: [[ 33.42, 45.34, 'ACN' ], [ 35.92, 45.34, 'NEUT' ]],
	L1: [[ 25.49, 47.69, 'BULK' ], [ 27.99, 47.69, 'RECT' ]],
	C3: [[ 31.79, 56.27, 'RTN' ], [ 31.79, 51.27, 'RECT' ]],
	C4: [[ 18.82, 53.71, 'PGND' ], [ 23.82, 53.71, 'BULK' ]],
	R3: [[ 5.72, 50.07, 'PGND' ], [ 5.72, 39.91, 'VS' ]],
	JMP1: [[ 13.97, 42.69, 'HV' ], [ 29.21, 42.69, 'BULK' ]],
	Q1: [[ 16.31, 39.82, 'GATE' ], [ 18.56, 39.82, 'SW' ], [ 20.81, 39.82, 'CS' ]],
	JMP2: [[ 4.78, 35.97, 'COLL' ], [ 9.86, 35.97, 'VDD' ]],
	T1: [[ 12.955, 34.91, 'AUX' ], [ 15.455, 34.91, 'PGND' ], [ 17.955, 34.91, 'SW' ], [ 20.455, 34.91, '' ], [ 22.955, 34.91, 'BULK' ], [ 12.955, 26.4, '' ], [ 15.455, 26.4, '' ], [ 17.955, 26.4, '' ], [ 20.455, 26.4, '' ], [ 22.955, 26.4, '' ]],
	C6: [[ 36.12, 34.33, 'BULK' ], [ 36.12, 24.46, 'SGND' ]],
	U2: [[ 5.91, 25.71, 'LEDA' ], [ 8.45, 25.71, 'KATH' ], [ 8.45, 33.33, 'EMIT' ], [ 5.91, 33.33, 'COLL' ]],
	C8: [[ 25.53, 26.86, 'FLA' ], [ 32.18, 14.96, 'SGND' ], [ 31.65, 18.96, 'VSEC' ], [ 33.65, 18.96, 'SGND' ]],
	C10: [[ 24.36, 18.11, 'VOUT' ], [ 24.36, 16.11, 'SGND' ]],
	R15: [[ 4.86, 16.83, 'LEDA' ], [ 15.02, 16.83, 'VOUT' ]],
	JMP3: [[ 17.18, 20.74, 'R17J' ], [ 17.18, 15.66, 'SGND' ]],
	TP1: [[ 13.47, 53.69, 'PGND' ]],
	TP2: [[ 19.74, 17.9, 'VOUT' ]],
	TP3: [[ 14.56, 20.51, 'TP3N' ]],
	TP4: [[ 34.44, 13.09, 'SGND' ]],
	TP5: [[ 19.69, 6.61, 'VOUT' ]],
	TP6: [[ 26.13, 6.61, 'SGND' ]],
	J2: [[ 19.57, 9.98, 'VOUT' ], [ 22.07, 9.98, '' ], [ 24.07, 9.98, '' ], [ 26.57, 9.98, 'SGND' ], [ 16.54, 12.67, 'SGND' ], [ 29.6, 12.67, 'SGND' ]],
	D2: [[ 34.71, 53.94, 'RTN' ], [ 37.21, 53.94, 'ACL' ], [ 34.71, 47.74, 'ACN' ], [ 37.21, 47.74, 'RECT' ]],
	R5: [[ 27.64, 56.47, 'PGND' ], [ 29.64, 56.47, 'RTN' ]],
	R10: [[ 17.86, 49.93, 'CS' ], [ 17.86, 51.93, 'PGND' ]],
	R11: [[ 20.24, 49.93, 'CS' ], [ 20.24, 51.93, 'PGND' ]],
	R9: [[ 17.47, 48.02, 'CSP' ], [ 19.47, 48.02, 'CS' ]],
	R8: [[ 15.56, 46.4, 'DRV' ], [ 17.56, 46.4, 'GATE' ]],
	U1: [[ 8.64, 44.12, 'VDD' ], [ 8.64, 45.39, 'VS' ], [ 8.64, 46.66, 'FB' ], [ 8.64, 47.93, 'PGND' ], [ 14.04, 44.12, 'HV' ], [ 14.04, 46.66, 'DRV' ], [ 14.04, 47.93, 'CSP' ]],
	R4: [[ 6.83, 46.24, 'FB' ], [ 6.83, 48.24, 'PGND' ]],
	R6: [[ 3.79, 45.18, 'R6R7' ], [ 5.79, 45.18, 'FB' ]],
	C5: [[ 5.53, 41.63, 'EMIT' ], [ 5.53, 43.63, 'R6R7' ]],
	R7: [[ 3.86, 41.63, 'EMIT' ], [ 3.86, 43.63, 'R6R7' ]],
	R2: [[ 7.22, 38.76, 'AUX' ], [ 7.22, 40.76, 'VS' ]],
	C1: [[ 9.08, 42.15, 'VDD' ], [ 11.08, 42.15, 'PGND' ]],
	C2: [[ 9.08, 40.06, 'VDD' ], [ 11.08, 40.06, 'PGND' ]],
	D1: [[ 9.65, 37.45, '' ], [ 9.65, 39.35, 'VDD' ], [ 11.75, 38.4, 'R1D1' ]],
	R1: [[ 13.12, 36.42, 'AUX' ], [ 13.12, 38.42, 'R1D1' ]],
	R12: [[ 23.02, 37.06, 'SW' ], [ 23.02, 40.06, 'CLA' ]],
	D4: [[ 25.84, 39.65, 'CLA' ], [ 29.84, 39.65, 'CLK' ]],
	D3: [[ 25.95, 35.73, 'BULK' ], [ 30.25, 35.73, 'CLK' ]],
	D5: [[ 27.72, 29.52, 'FLA' ], [ 27.72, 27.62, 'FLA' ], [ 31.2, 28.57, 'VSEC' ]],
	D6: [[ 27.72, 25.18, 'FLA' ], [ 27.72, 23.28, 'FLA' ], [ 31.2, 24.23, 'VSEC' ]],
	C7: [[ 31.67, 21.55, 'VSEC' ], [ 33.67, 21.55, 'SGND' ]],
	L2: [[ 28.1, 20.25, 'VSEC' ], [ 28.1, 17.19, 'VOUT' ]],
	R17: [[ 19.64, 21.27, 'R17J' ], [ 19.64, 23.27, 'ANODE' ]],
	U3: [[ 7.87, 23.8, 'KATH' ], [ 9.97, 24.75, 'ANODE' ], [ 9.97, 22.85, 'REF' ]],
	R16: [[ 8.02, 19.9, 'LEDA' ], [ 8.02, 21.5, 'KATH' ]],
	C11: [[ 9.62, 19.9, 'SGND' ], [ 9.62, 21.5, 'KATH' ]],
	C13: [[ 11.22, 19.9, 'REF' ], [ 11.22, 21.5, 'KATH' ]],
	R21: [[ 15.73, 18.67, 'TP3N' ], [ 17.73, 18.67, 'VOUT' ]],
	R19: [[ 12.04, 18.5, 'REF' ], [ 14.04, 18.5, 'TP3N' ]],
	R20: [[ 12.7, 14.93, 'SGND' ], [ 12.7, 16.93, 'REF' ]],
	C14: [[ 22.24, 12.05, 'VOUT' ], [ 24.24, 12.05, 'SGND' ]],
	C15: [[ 22.03, 6.8, 'VOUT' ], [ 24.03, 6.8, 'SGND' ]]
};

/** The board's size, from its maker's drawings: 49.5 by 63.8 mm, measured; 1.6 mm thick, assumed, since it is not given. */
export const BOARD = { width: 49.5, length: 63.8, thickness: 1.6 };

/**
 * The copper under the board, this model's own routing between the measured pads: `tracks` as [ net, width, x, y, x, y, ... ],
 * `pour` as [ net, [ x, y, ... ] ] for the area of output ground, and `pads` as the board's pad list (see `BoardModel`).
 */
export const COPPER = { tracks: LAYOUT.tracks.bottom, pour: LAYOUT.pour.bottom, pads: LAYOUT.pads };

/** Height of the copper under the board, in the model's coordinates. */
export const COPPER_Z = - BOARD.thickness - 0.06;

/**
 * The slot milled through the board between the mains side and the output side: from x = 22.3 to 40.8 mm at y = 31.2 mm,
 * 0.83 mm wide with round ends, measured from the copper plot; the copper either side of it comes 1.275 mm apart, as the
 * copper plot shows about 1.2 to 1.3 mm.
 */
export const SLOT = { from: new Vector3( 22.3, 31.2, 0 ), to: new Vector3( 40.8, 31.2, 0 ), width: 0.83, copperGap: 1.275, edges: [ 31.2 + 0.625 + 0.0125, 31.2 - 0.625 - 0.0125 ] };

/**
 * Every part that can be lifted off, with its maker's part number and size, how far it is lifted when the board is taken
 * apart (negative for the parts under the board, which drop away from it), and whether it is under the board.
 */
export const PARTS = {
	J1: { name: 'screw terminal', number: 'Phoenix Contact 1715721', size: '10.16 × 9.8 × 13.8 mm', lift: 30 },
	F1: { name: 'fuse', number: 'Bel Fuse RST 2', size: '8.35 × 4.0 × 7.7 mm', lift: 26 },
	RT1: { name: 'inrush limiter', number: 'Ametherm SL03 10001', size: '3.7 mm disc', lift: 24 },
	D2: { name: 'bridge rectifier', number: 'Diodes Inc HD06-T', size: '4.7 × 3.8 × 2.5 mm', lift: - 14, under: true },
	C3: { name: 'bulk capacitor', number: 'Chemi-Con EKXG401ELL6R8MJ16S', size: '10 × 16 mm', lift: 30 },
	L1: { name: 'input choke', number: 'Würth 7447462221', size: '6 × 8.5 mm', lift: 26 },
	C4: { name: 'bulk capacitor', number: 'Chemi-Con EKXG401ELL6R8MJ16S', size: '10 × 16 mm', lift: 30 },
	Q1: { name: 'switching transistor', number: 'ST STU7NM60N', size: '6.6 × 6.1 × 2.3 mm', lift: 26 },
	U1: { name: 'controller', number: 'TI UCC28740', size: '4.9 × 3.9 × 1.75 mm', lift: - 14, under: true },
	T1: { name: 'transformer', number: 'Würth 7508111111', size: '15.24 × 14.73 × 14.73 mm', lift: 34 },
	D5: { name: 'output rectifier', number: 'Diodes Inc SBR10U45SP5', size: '6.5 × 4.0 × 1.1 mm', lift: - 14, under: true },
	D6: { name: 'output rectifier', number: 'Diodes Inc SBR10U45SP5', size: '6.5 × 4.0 × 1.1 mm', lift: - 14, under: true },
	C8: { name: 'output capacitor', number: 'Nichicon RNE0J271MDS1', size: '5 × 8 mm', lift: 26 },
	L2: { name: 'output choke', number: 'Coilcraft XAL4020-102', size: '4.0 × 4.0 × 2.1 mm', lift: - 14, under: true },
	C10: { name: 'output capacitor', number: 'Nichicon RNE0J271MDS1', size: '5 × 8 mm', lift: 26 },
	J2: { name: 'USB socket', number: 'CnC Tech 1002-021-01000', size: '13.10 × 5.72 × 15.0 mm', lift: 30 },
	U2: { name: 'optocoupler', number: 'Lite-On LTV-817A', size: '4.6 × 6.5 × 3.5 mm', lift: 24 },
	U3: { name: 'voltage reference', number: 'TI TL431AIDBZ', size: '2.9 × 1.3 mm', lift: - 14, under: true },
	C6: { name: 'safety capacitor', number: 'TDK CD70-B2GA101KYNS', size: '7 mm disc', lift: 24 }
};

/**
 * The parts in the order the current meets them, from the mains terminal to the USB socket and back through the feedback
 * and the safety capacitor; parts in one group are lifted together.
 */
export const ORDER = [[ 'J1' ], [ 'F1', 'RT1' ], [ 'D2' ], [ 'C3' ], [ 'L1', 'C4' ], [ 'Q1', 'U1' ], [ 'T1' ], [ 'D5', 'D6' ], [ 'C8' ], [ 'L2', 'C10' ], [ 'J2' ], [ 'U2', 'U3' ], [ 'C6' ]];

/**
 * The line between the mains side of the board, above it, and the output side, below it, as [ x, y ] in board millimetres:
 * across the optocoupler between its two rows of pins, under the transformer between its two rows, along the slot and on
 * to the board's edge; only the parts in `CROSSING` stand on both sides of it.
 */
export const BARRIER = [[ 0, 29.52 ], [ 10.3, 29.52 ], [ 11.5, 30.65 ], [ 22.0, 30.65 ], [ 22.3, 31.2 ], [ 40.8, 31.2 ], [ 49.5, 31.2 ]];

/** The three things allowed to cross the gap between the mains side and the output side. */
export const CROSSING = [ 'T1', 'U2', 'C6' ];

/**
 * Paths the current takes through the copper, as [ x, y ] in board millimetres; each runs from pin to pin along the
 * tracks, and a part's own pins are joined straight across it.
 */
export const PATHS = {
	// one half cycle of the mains: in through the fuse and the bridge into the first bulk capacitor, back through the thermistor
	mains: [[ 42.53, 50.91 ], [ 40.53, 53.2 ], [ 40.53, 55.95 ], [ 45.61, 55.95 ], [ 45.61, 57.6 ], [ 44.5, 58.7 ], [ 38.4, 58.7 ], [ 37.21, 57.5 ], [ 37.21, 53.94 ], [ 37.21, 47.74 ], [ 37.21, 49.0 ], [ 35.9, 50.6 ], [ 31.79, 51.27 ], [ 31.79, 56.27 ], [ 32.9, 55.6 ], [ 34.71, 53.94 ], [ 34.71, 47.74 ], [ 33.42, 45.34 ], [ 35.92, 45.34 ], [ 37.0, 44.4 ], [ 41.4, 44.4 ], [ 42.53, 45.84 ]],
	// the switching loop: from the second bulk capacitor through the primary winding, the transistor and the sense resistors
	primary: [[ 23.82, 53.71 ], [ 24.5, 52.6 ], [ 24.5, 48.7 ], [ 25.49, 47.69 ], [ 26.6, 45.6 ], [ 28.5, 43.4 ], [ 29.21, 42.69 ], [ 32.3, 41.4 ], [ 32.3, 35.2 ], [ 33.4, 34.0 ], [ 34.6, 32.6 ], [ 24.4, 32.6 ], [ 22.955, 34.91 ], [ 17.955, 34.91 ], [ 17.955, 36.8 ], [ 18.56, 37.4 ], [ 18.56, 39.82 ], [ 20.81, 39.82 ], [ 20.81, 46.9 ], [ 20.24, 47.5 ], [ 20.24, 49.93 ], [ 20.24, 51.93 ], [ 20.24, 52.5 ], [ 18.82, 52.5 ], [ 18.82, 53.71 ], [ 23.82, 53.71 ]],
	// the output: from the transformer's S lead through the rectifiers, the output filter and the USB socket, back by its F lead
	secondary: [[ 25.53, 26.86 ], [ 27.72, 26.86 ], [ 27.72, 28.57 ], [ 31.2, 28.57 ], [ 31.2, 20.2 ], [ 31.2, 21.0 ], [ 29.8, 20.25 ], [ 28.1, 20.25 ], [ 28.1, 17.19 ], [ 27.0, 18.11 ], [ 24.36, 18.11 ], [ 19.74, 17.9 ], [ 20.5, 16.4 ], [ 20.5, 13.0 ], [ 19.57, 11.2 ], [ 19.57, 9.98 ], [ 26.57, 9.98 ], [ 32.18, 14.96 ]],
	// the feedback: from the output through R15 and the light-emitting diode of the optocoupler into the reference U3
	feedback: [[ 15.02, 16.83 ], [ 4.86, 16.83 ], [ 5.2, 17.6 ], [ 5.2, 24.8 ], [ 5.91, 25.71 ], [ 8.45, 25.71 ], [ 7.87, 23.8 ], [ 9.97, 24.75 ], [ 19.0, 24.75 ], [ 19.64, 23.27 ], [ 19.64, 21.27 ], [ 17.18, 20.74 ], [ 17.18, 15.66 ]]
};

const _v = /*@__PURE__*/ new Vector3();

/**
 * The radius of the ball about `centre` that holds every vertex of `object`, as it is now.
 *
 * @param {Object3D} object
 * @param {Vector3} centre - In the object's parent's coordinates.
 * @return {number}
 */
function reach( object, centre ) {

	let r = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) r = Math.max( r, _v.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld ).distanceToSquared( centre ) );

	} );
	return Math.sqrt( r );

}

/** The board with the slots milled through it as well as its holes. */
class SlottedBoard extends BoardModel {

	_outline() {

		const s = super._outline();
		for ( const [ x0, y0, x1, y1, w ] of this.layout.slots ) s.holes.push( stadium( x0, y0, x1, y1, w / 2 ) );
		return s;

	}

}

const part = ( geometry, color ) => inkedMesh( geometry, { color, cap: 'none', width: 1 } );

/**
 * The Europlug of the lead, its face at x = 0 and its pins along +X, with its broad side along Y. The pins are 19 mm long,
 * 4 mm across for their last 9 mm and sleeved 3.8 mm across for their first 10, 18.5 mm apart at the face and 17.5 mm at the
 * tips, and the face fits within 35.3 by 13.7 mm with 45 degree corners, all from its standard; the size of the corners,
 * the depth of the body, its colour and the cord are assumed.
 *
 * @return {{group: Group, pins: Array<Mesh>, tips: Array<Vector3>}}
 */
export function europlug() {

	const group = new Group(), W = 35.3 / 2, T = 13.7 / 2, c = 4, depth = 12;
	const face = polygon( [[ - W + c, - T ], [ W - c, - T ], [ W, - T + c ], [ W, T - c ], [ W - c, T ], [ - W + c, T ], [ - W, T - c ], [ - W, - T + c ]] );
	const body = extrude( face, depth, { chamfer: 0.8 } ).applyMatrix4( new Matrix4().set( 0, 0, 1, - depth / 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 ) );
	const relief = revolve( [[ 0, - depth + 0.4 ], [ 6.2, - depth + 0.4 ], [ 5.4, - depth - 2.5 ], [ 3.6, - depth - 5.5 ], [ 3.2, - depth - 6.2 ], [ 0, - depth - 6.2 ]], 40 ).rotateZ( - Math.PI / 2 );
	group.add( part( body, COLORS.plug ), part( relief, COLORS.plug ) );
	const lean = Math.atan2( 0.5, 19 ), pins = [], tips = [];
	for ( const side of [ - 1, 1 ] ) {

		const sleeve = revolve( [[ 0, - 0.5 ], [ 1.9, - 0.5 ], [ 1.9, 9.85 ], [ 1.75, 10 ], [ 0, 10 ]], 32 ).rotateZ( - Math.PI / 2 );
		const tip = revolve( [[ 0, 9.9 ], [ 2, 9.9 ], [ 2, 17.6 ], [ 1.82, 18.4 ], [ 1.4, 18.85 ], [ 0.7, 19 ], [ 0, 19 ]], 32 ).rotateZ( - Math.PI / 2 );
		const m = part( tip, '#D2D2D2' ), s = part( sleeve, COLORS.plug );
		for ( const mesh of [ m, s ] ) {

			mesh.rotation.z = side * lean;
			mesh.position.y = side * 9.25;
			group.add( mesh );

		}

		pins.push( m );
		tips.push( new Vector3( Math.cos( lean ) * 15, side * ( 9.25 - Math.sin( lean ) * 15 ), 0 ) );

	}

	return { group, pins, tips };

}

/**
 * The phone charger board as a model, with the Europlug wired to its input and a USB plug and cable in its socket.
 *
 * Every named part (see `PARTS`) is its own group in `parts` and can be lifted or tinted; the other small parts are merged
 * into the board. Coordinates are the board's: millimetres, origin at the lower left corner of the board's top face, the
 * USB socket towards -Y, the mains terminal at +X, parts towards +Z and the copper under the board at z = COPPER_Z.
 */
export class ChargerModel {

	/**
	 * @param {Object} [o]
	 * @param {boolean} [o.plug=true] - Builds the Europlug and the lead to the screw terminal.
	 * @param {boolean} [o.cable=true] - Builds the USB plug and its cable.
	 * @param {number} [o.width=1] - Outline width, CSS px.
	 */
	constructor( { plug = true, cable = true, width = 1 } = {} ) {

		/** The board, a `BoardModel`: use its `trace( nets, colour )` to mark copper. */
		this.board = new SlottedBoard( LAYOUT, { separate: Object.keys( PARTS ), colors: COLORS, thickness: BOARD.thickness, clearance: 0.25, width } );
		/** @type {Group} Everything, in the board's coordinates. */
		this.root = new Group();
		this.root.add( this.board.root );
		/** @type {Map<string, Group>} The named parts. */
		this.parts = this.board.parts;
		/** @type {Group|null} */
		this.plug = plug ? this._plug() : null;
		/** @type {Group|null} */
		this.cable = cable ? this._cable() : null;
		if ( this.plug ) this.root.add( this.plug );
		if ( this.cable ) this.root.add( this.cable );
		/** The middle of the board, half way up its tallest parts. */
		this.boardCentre = new Vector3( BOARD.width / 2, BOARD.length / 2, 6 );
		/** Radius of the ball about `boardCentre` that holds the board and its parts at rest. */
		this.boardExtent = reach( this.board.root, this.boardCentre );
		/** The middle of everything that was built, the plug and cable included. */
		this.centre = this._middle();
		/** Radius of the ball about `centre` that holds everything at rest, so that a view framed on it keeps one size at every angle. */
		this.extent = reach( this.root, this.centre );
		this._base = new Map();
		this._lifted = 0;

	}

	/**
	 * Shows or hides pieces of the model; flags left out are not changed.
	 *
	 * @param {Object} flags
	 * @param {boolean} [flags.board] - The board, its copper and printing and the small merged parts.
	 * @param {boolean|Array<string>} [flags.parts] - All named parts, or only those listed.
	 * @param {boolean} [flags.plug]
	 * @param {boolean} [flags.cable]
	 */
	show( { board, parts: named, plug, cable } = {} ) {

		if ( board !== undefined ) this.board.board.visible = this.board.rest.visible = board;
		if ( named !== undefined ) for ( const [ name, group ] of this.parts ) group.visible = Array.isArray( named ) ? named.includes( name ) : named;
		if ( plug !== undefined && this.plug ) this.plug.visible = plug;
		if ( cable !== undefined && this.cable ) this.cable.visible = cable;

	}

	/**
	 * Takes the board apart: as `t` runs from 0 to 1 the groups of `ORDER` are lifted off one after another, each by its
	 * `PARTS[ name ].lift`, the parts on top upwards and those underneath downwards.
	 *
	 * @param {number} t
	 * @return {number} Index in `ORDER` of the group moving now, or the last one lifted.
	 */
	explode( t ) {

		const n = ORDER.length, u = Math.max( 0, Math.min( 1, t ) ) * n;
		for ( let i = 0; i < n; i ++ ) {

			const k = smoothstep( i, i + 1, u );
			for ( const name of ORDER[ i ] ) {

				const group = this.parts.get( name );
				group.position.z = group.userData.home.z + PARTS[ name ].lift * k;

			}

		}

		this._lifted = Math.min( n - 1, Math.floor( u ) );
		return this._lifted;

	}

	/**
	 * How far a group of `ORDER` has been lifted, 0 to 1, for a value of `t` given to `explode`.
	 *
	 * @param {number} t
	 * @param {number} i - Index in `ORDER`.
	 * @return {number}
	 */
	static lifted( t, i ) {

		return smoothstep( i, i + 1, Math.max( 0, Math.min( 1, t ) ) * ORDER.length );

	}

	/**
	 * The pins of a part: where each meets the board, on its top face for parts on top and on the copper side for parts
	 * underneath, and the net it belongs to ('' for pins not connected).
	 *
	 * @param {string} name - A designator such as 'T1' or 'R15'.
	 * @return {Array<{position: Vector3, net: string}>}
	 */
	pins( name ) {

		const under = PARTS[ name ] && PARTS[ name ].under || LAYOUT.parts.some( ( p ) => p[ 0 ] === name && p[ 6 ] === 'under' );
		return ( PINS[ name ] || [] ).map( ( [ x, y, net ] ) => ( { position: new Vector3( x, y, under ? - BOARD.thickness : 0 ), net } ) );

	}

	/**
	 * Where a part's pin on a net meets the board.
	 *
	 * @param {string} name
	 * @param {string} net
	 * @param {Vector3} [out]
	 * @return {Vector3|null}
	 */
	pin( name, net, out = new Vector3() ) {

		const p = ( PINS[ name ] || [] ).find( ( q ) => q[ 2 ] === net );
		if ( ! p ) return null;
		const under = PARTS[ name ] && PARTS[ name ].under;
		return out.set( p[ 0 ], p[ 1 ], under ? - BOARD.thickness : 0 );

	}

	/**
	 * Tints a named part towards a colour, 0 leaving it as built and 1 painting it in the colour.
	 *
	 * @param {string} name
	 * @param {Color|string} color
	 * @param {number} amount
	 */
	tint( name, color, amount ) {

		this.parts.get( name ).traverse( ( o ) => {

			if ( ! o.isMesh || ! o.material.color || o.isLineSegments2 ) return;
			if ( ! this._base.has( o ) ) this._base.set( o, o.material.color.clone() );
			o.material.color.copy( this._base.get( o ) ).lerp( _tint.set( color ), amount );

		} );

	}

	/** The middle of the box around everything built. */
	_middle() {

		const lo = new Vector3( Infinity, Infinity, Infinity ), hi = lo.clone().negate();
		this.root.updateMatrixWorld( true );
		this.root.traverse( ( o ) => {

			if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position ) return;
			const p = o.geometry.attributes.position;
			for ( let i = 0; i < p.count; i ++ ) {

				_v.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld );
				lo.min( _v );
				hi.max( _v );

			}

		} );
		return lo.add( hi ).multiplyScalar( 0.5 );

	}

	/**
	 * The Europlug and its lead: a round cord, assumed 5.6 mm across, from the plug to the screw terminal, where it splits into
	 * a brown wire for the line and a blue one for the neutral, colours assumed after the usual European code, each stripped
	 * for the 7 mm its maker gives and clamped in the terminal.
	 */
	_plug() {

		const g = new Group(), { group } = europlug();
		group.position.set( 72, 40, 2.5 );
		g.add( group );
		const entry = 47.43, z = 4.9;
		for ( const [ y, color ] of [[ 50.91, COLORS.brown ], [ 45.84, COLORS.insulBlue ]] ) {

			g.add( part( wire( [[ entry - 5, y, z ], [ entry + 2, y, z ]], 0.56, { segments: 6 } ), '#C98A4B' ) );
			g.add( part( wire( [[ entry + 1.9, y, z ], [ entry + 3.2, y, z - 0.2 ], [ 50.4, ( y + 47.6 ) / 2, 3.9 ], [ 51.6, 47.6 + ( y - 47.6 ) * 0.2, 3.4 ]], 1.2, { segments: 28, sides: 14 } ), color ) );

		}

		g.add( part( wire( [[ 51.2, 47.8, 3.4 ], [ 52.4, 45.4, 3.0 ], [ 53.4, 42.2, 2.6 ], [ 54.4, 40, 2.5 ], [ 55.8, 40, 2.5 ]], 2.8, { segments: 40, sides: 18 } ), COLORS.cord ) );
		return g;

	}

	/**
	 * A USB plug pushed into the socket and its cable leading away. Its shell, 12.0 by 4.5 mm, is assumed to fit the socket's
	 * opening; the grip, the cable 3.6 mm across and where it ends are assumed.
	 */
	_cable() {

		const g = new Group(), x = 23.07, y = 11.33, ring = new Shape(), t = 0.25;
		rectangle( 12, 4.5, 0, 0.35, 3 ).forEach( ( [ a, b ], i ) => i === 0 ? ring.moveTo( a, b ) : ring.lineTo( a, b ) );
		ring.closePath();
		ring.holes.push( polygon( rectangle( 12 - 2 * t, 4.5 - 2 * t, 0, 0.2, 3 ).map( ( [ a, b ] ) => [ a, b ] ).reverse() ) );
		g.add( part( extrude( ring, 12.1 ).translate( x, y, 4.5 + 6.05 ), '#CFD3D6' ) );
		const grip = loft( [ rectangle( 15.4, 7.4, 16.6, 1.6, 5 ), rectangle( 16, 8, 17.4, 2, 5 ), rectangle( 16, 8, 28.4, 2, 5 ), rectangle( 15, 7, 29.4, 1.6, 5 ) ] ).translate( x, y, 0 );
		g.add( part( grip, COLORS.usb ), part( lathe( [[ 0, 29 ], [ 3.3, 29 ], [ 2.9, 31.5 ], [ 2.2, 33.6 ], [ 0, 33.6 ]], 32 ).translate( x, y, 0 ), COLORS.usb ) );
		const path = [[ x, y, 33 ], [ x, y - 0.3, 35.2 ], [ x, y - 3.6, 37.6 ], [ x, y - 9, 38.2 ], [ x, y - 14, 37.6 ], [ x, y - 17.5, 37.4 ]];
		g.add( part( wire( path, 1.8, { segments: 64, sides: 16 } ), COLORS.usb ) );
		g.add( part( lathe( [[ 0, - 0.08 ], [ 1.8, - 0.08 ], [ 1.8, 0.04 ], [ 0, 0.04 ]], 20 ).rotateX( Math.PI / 2 ).translate( x, y - 17.5, 37.4 ), '#9C9EA0' ) );
		return g;

	}

}

const _tint = /*@__PURE__*/ new Color();
