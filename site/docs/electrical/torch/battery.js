// One Energizer E95 alkaline D cell, the torch's battery: its parts as closed solids that can be cut open lengthwise, and
// the numbers that describe how it gives up its charge. The outside follows the maker's drawing; the inside follows the
// maker's list of parts, with the layer sizes worked out from a D cell's published volumes where nobody gives them.
import { Group } from 'naz.js';
import { mix, palette, parts, recolor } from 'naz.js/explain';
import { part, STEEL, DARK } from '../../common.js';

/**
 * Sizes of the cell in millimetres. The cell stands on its negative end at y = 0 with its axis along +Y, so that the
 * positive pip is on top.
 *
 * Exact, from the maker's drawing: height 59.5 to 61.5 and diameter 32.3 to 34.2 (the middle of each is used), a
 * positive pip at most 9.5 across and at least 1.5 high, a negative flat at least 18 across.
 *
 * Assumed, since nothing is published for this cell: a steel can 0.25 thick under a label 0.05 thick, which leaves
 * 32.6 inside; an inside height of 49, which is a D cell's 41 cm³ inside volume over that bore; a cathode ring from
 * radius 11.6 to the can, which holds a D cell's 20.4 cm³ of cathode; a separator 0.2 thick, a brass collector 2
 * across and 47 long, the seal's shape, the gas space and the covers' sheet, 0.3 thick.
 */
export const CELL = {
	height: 60.5, radius: 16.6,
	label: 0.05, wall: 0.25, bore: 16.3, top: 58.75, // the inside of the can's closed end
	pip: 4.75, pipHeight: 1.5, flat: 9.5,
	cathode: { inner: 11.6, outer: 16.3, bottom: 10, top: 58.75 },
	separator: { inner: 11.4, outer: 11.6, bottom: 9.5 },
	anode: { radius: 11.4, bottom: 11.5 },
	collector: { radius: 1, head: 2.2, tip: 47.8 },
	seal: { bottom: 0.75, top: 9.5 }
};

// --- profiles ----------------------------------------------------------------------

/**
 * Points along a circular arc in the profile plane, [ radius, y ] pairs, from angle `a0` to `a1` (radians from +r towards +y).
 *
 * @param {number} cr - Centre, radius coordinate.
 * @param {number} cy - Centre, height.
 * @param {number} rad - Radius of the arc.
 * @param {number} a0
 * @param {number} a1
 * @param {number} [n=8] - Pieces.
 * @return {Array<Array<number>>}
 */
function arc( cr, cy, rad, a0, a1, n = 8 ) {

	const out = [];
	for ( let i = 0; i <= n; i ++ ) {

		const a = a0 + ( a1 - a0 ) * i / n;
		out.push( [ cr + rad * Math.cos( a ), cy + rad * Math.sin( a ) ] );

	}

	return out;

}

/**
 * A sheet of even thickness bent along a path in the profile plane, as the closed outline a revolved solid needs: the
 * path offset by half the thickness to either side, joined at the ends. A path that starts on the axis keeps that end
 * on the axis, so the sheet closes over it.
 *
 * @param {Array<Array<number>>} path - [ radius, y ] points along the middle of the sheet.
 * @param {number} t - Thickness.
 * @return {Array<Array<number>>} A closed profile, counter-clockwise.
 */
function sheet( path, t ) {

	const left = [], right = [], n = path.length;
	for ( let i = 0; i < n; i ++ ) {

		// the normal at a point is the average of the normals of the two pieces it joins
		const a = path[ Math.max( 0, i - 1 ) ], b = path[ Math.min( n - 1, i + 1 ) ];
		const dx = b[ 0 ] - a[ 0 ], dy = b[ 1 ] - a[ 1 ], l = Math.hypot( dx, dy ) || 1, nx = - dy / l, ny = dx / l;
		const onAxis = path[ i ][ 0 ] === 0 && ( i === 0 || i === n - 1 );
		left.push( [ onAxis ? 0 : path[ i ][ 0 ] + nx * t / 2, path[ i ][ 1 ] + ny * t / 2 ] );
		right.push( [ onAxis ? 0 : path[ i ][ 0 ] - nx * t / 2, path[ i ][ 1 ] - ny * t / 2 ] );

	}

	const loop = left.concat( right.reverse() );
	if ( path[ 0 ][ 0 ] !== 0 ) loop.push( loop[ 0 ] );
	return counterClockwise( loop );

}

/**
 * Puts a closed profile in the order `parts.revolve` needs for its faces to look outwards.
 *
 * @param {Array<Array<number>>} profile
 * @return {Array<Array<number>>}
 */
function counterClockwise( profile ) {

	let area = 0;
	for ( let i = 0; i < profile.length - 1; i ++ ) area += profile[ i ][ 0 ] * profile[ i + 1 ][ 1 ] - profile[ i + 1 ][ 0 ] * profile[ i ][ 1 ];
	return area < 0 ? profile.slice().reverse() : profile;

}

/**
 * The outlines of every part, [ radius, y ] in millimetres, ready to be revolved about the cell's axis.
 *
 * @return {Object<string, Array<Array<number>>>}
 */
export function cellProfiles() {

	const C = CELL, w = C.wall / 2, can = C.radius - C.label - w; // the middle of the can's wall

	// the can: closed at the positive end with a rounded shoulder, its open end rolled inwards over the seal
	const canPath = [[ 0, C.top + w ], [ 15.75, C.top + w ], ...arc( 15.75, 58.2, can - 15.75, Math.PI / 2, 0 ).slice( 1 ), [ can, 1.325 ], ...arc( 15.725, 1.325, can - 15.725, 0, - Math.PI / 2 ).slice( 1 ), [ 13.8, 0.625 ]];

	// the label follows the can's outside, lapping over the shoulder and under the rolled edge
	const out = can + w + C.label / 2;
	const labelPath = [[ 14.6, C.top + C.wall + C.label / 2 ], [ 15.75, C.top + C.wall + C.label / 2 ], ...arc( 15.75, 58.2, out - 15.75, Math.PI / 2, 0 ).slice( 1 ), [ out, 1.325 ], ...arc( 15.725, 1.325, out - 15.725, 0, - Math.PI / 2 ).slice( 1 ), [ 14.6, 0.625 - w - C.label / 2 ]];

	// the positive cover: a flange welded on the can's end and the pip pressed up in the middle
	const p = C.height - 0.15, flange = C.top + C.wall + 0.15;
	const positivePath = [[ 0, p ], [ C.pip - 0.75, p ], ...arc( C.pip - 0.75, p - 0.6, 0.6, Math.PI / 2, 0, 5 ).slice( 1 ), [ C.pip - 0.15, flange + 0.45 ], ...arc( C.pip + 0.3, flange + 0.45, 0.45, Math.PI, Math.PI * 1.5, 5 ).slice( 1 ), [ 7, flange ]];

	// the negative cover: a flat that stands lowest, rising to a rim held in the seal
	const negativePath = [[ 0, 0.15 ], [ C.flat, 0.15 ], [ 10.3, 0.35 ], [ 10.9, 0.8 ], [ 11.5, 1.35 ], [ 14.8, 1.35 ]];

	// the nylon seal: a hub round the collector, a disc with a thin ring that tears open as a vent, and a skirt that
	// holds the negative cover's rim in a groove and is squeezed against the can by the rolled edge
	const seal = [
		[ 1, 2 ], [ 2.6, 2 ], [ 2.6, 7.4 ], [ 5, 7.4 ], [ 5, 8.05 ], [ 6.5, 8.05 ], [ 6.5, 7.4 ], [ 13.8, 7.4 ], [ 13.8, 1.5 ], [ 15, 1.5 ], [ 15, 1.2 ], [ 13.8, 1.2 ],
		[ 13.8, C.seal.bottom ], ...arc( 15.725, 1.325, C.bore - 15.725, - Math.PI / 2, 0, 6 ), [ C.bore, C.seal.top ], [ 14.6, C.seal.top ], [ 14.6, 8.4 ], [ 2.6, 8.4 ], [ 2.6, 9 ], [ 1, 9 ], [ 1, 2 ]
	];

	// the cathode ring, its top corner following the can's shoulder
	const K = C.cathode;
	const cathode = [[ K.inner, K.bottom ], [ K.outer, K.bottom ], [ K.outer, 58.2 ], ...arc( 15.75, 58.2, K.outer - 15.75, 0, Math.PI / 2, 6 ).slice( 1 ), [ K.inner, K.top ], [ K.inner, K.bottom ]];

	// the separator: a cup whose closed end rests on the can's end
	const S = C.separator;
	const separator = [[ S.inner, S.bottom ], [ S.outer, S.bottom ], [ S.outer, K.top ], [ 0, K.top ], [ 0, K.top - 0.2 ], [ S.inner, K.top - 0.2 ], [ S.inner, S.bottom ]];

	// the zinc gel fills the cup above a little gas space, round the collector
	const A = C.anode, T = C.collector;
	const anode = [[ T.radius, A.bottom ], [ A.radius, A.bottom ], [ A.radius, K.top - 0.2 ], [ 0, K.top - 0.2 ], [ 0, T.tip ], ...arc( 0, T.tip - T.radius, T.radius, Math.PI / 2, 0, 6 ).slice( 1 ), [ T.radius, A.bottom ]];

	// the brass collector, its head welded to the negative cover
	const collector = [[ 0, 0.3 ], [ T.head, 0.3 ], [ T.head, 0.8 ], [ T.radius, 0.8 ], [ T.radius, T.tip - T.radius ], ...arc( 0, T.tip - T.radius, T.radius, 0, Math.PI / 2, 6 ).slice( 1 ) ];

	return {
		can: sheet( canPath, C.wall ), label: sheet( labelPath, C.label ), positive: sheet( positivePath, 0.3 ), negative: sheet( negativePath, 0.3 ),
		seal: counterClockwise( seal ), cathode: counterClockwise( cathode ), separator: counterClockwise( separator ), anode: counterClockwise( anode ), collector: counterClockwise( collector )
	};

}

// --- the model ------------------------------------------------------------------------

/** What each part is and its colour: the active materials in the article's colours, the metal and plastic in greys. */
export function cellColors() {

	const P = palette();
	return { label: DARK, can: STEEL, positive: '#E2E2E2', negative: '#E2E2E2', seal: '#9C9C9C', cathode: P.c3, separator: P.c0, anode: P.c2, collector: P.c1 };

}

const ORDER = [ 'label', 'can', 'positive', 'negative', 'seal', 'cathode', 'separator', 'anode', 'collector' ];
const HATCH = { label: [ 45, 1 ], can: [ - 45, 1 ], positive: [ 45, 1 ], negative: [ 45, 1 ], seal: [ - 45, 1.4 ], cathode: [ 45, 2.4 ], separator: [ - 45, 1 ], anode: [ - 45, 2.4 ], collector: [ 45, 1 ] };

/**
 * One E95 cell as a group of parts.
 *
 * @param {Object} [o]
 * @param {number} [o.segments=96] - Pieces round the axis.
 * @param {Object<string, string>} [o.colors] - Colour of any part, by name, in place of `cellColors()`.
 * @return {{root: Group, parts: Object<string, Mesh>, cut: function(Section):void, use: function(number):void}} `cut( section )`
 *     lets a section open every part, and `use( fraction )` shows how much of the zinc and manganese dioxide has reacted,
 *     0 to 1, by shading them towards the white of zinc oxide and the brown of manganese oxyhydroxide.
 */
export function cellModel( { segments = 96, colors = {} } = {} ) {

	const root = new Group(), profiles = cellProfiles(), tones = Object.assign( cellColors(), colors ), meshes = {};
	for ( const name of ORDER ) {

		const mesh = part( parts.revolve( profiles[ name ], segments ), tones[ name ], name === 'label' || name === 'separator' ? { threshold: 60 } : undefined );
		mesh.name = name;
		meshes[ name ] = mesh;
		root.add( mesh );

	}

	// sixteen steps of each change of colour, made once, so that showing the cell's use creates nothing
	const zinc = [], manganese = [];
	for ( let i = 0; i < 16; i ++ ) {

		zinc.push( mix( tones.anode, '#E9E6DC', 0.75 * i / 15 ) );
		manganese.push( mix( tones.cathode, '#8A6A4E', 0.7 * i / 15 ) );

	}

	return {
		root,
		parts: meshes,
		cut( section ) {

			for ( const name of ORDER ) section.add( meshes[ name ], { angle: HATCH[ name ][ 0 ], spacing: HATCH[ name ][ 1 ] } );

		},
		use( fraction ) {

			const i = Math.round( 15 * Math.min( 1, Math.max( 0, fraction ) ) );
			recolor( meshes.anode, zinc[ i ] );
			recolor( meshes.cathode, manganese[ i ] );

		}
	};

}

// --- how the cell gives up its charge ---------------------------------------------------

/** The Faraday constant, C/mol, and the charge of one electron, C. */
export const FARADAY = 96485.33, ELECTRON = 1.602176634e-19;

/** Molar masses, g/mol. */
export const MOLAR = { zinc: 65.38, manganese: 86.94, water: 18.02 };

/**
 * The masses that have reacted once some charge has left the cell: two electrons for every atom of zinc, one for
 * every unit of manganese dioxide, and one molecule of water for every two electrons.
 *
 * @param {number} ah - Charge drawn, A h.
 * @param {Object} [out]
 * @return {{coulombs: number, electrons: number, zinc: number, manganese: number, water: number}} Masses in grams.
 */
export function reacted( ah, out = {} ) {

	const coulombs = ah * 3600, moles = coulombs / FARADAY;
	out.coulombs = coulombs;
	out.electrons = coulombs / ELECTRON;
	out.zinc = moles / 2 * MOLAR.zinc;
	out.manganese = moles * MOLAR.manganese;
	out.water = moles / 2 * MOLAR.water;
	return out;

}

/**
 * The cell as a voltage E behind a resistance r, both changing with the charge already drawn. From 0.5 to 11 A h the
 * values are solved from the maker's two lighting curves at equal charge; the open-circuit 1.6 V of a fresh cell is the
 * maker's own example; past 11 A h, where the two curves no longer give a steady answer, E is held and r is assumed to
 * rise so that the model ends both lighting curves at 0.8 V, and to climb steeply after that.
 */
export const DISCHARGE = {
	charge: [ 0, 0.5, 2, 5, 8, 10, 11, 11.8, 12.8, 13.6 ], // A h
	emf: [ 1.6, 1.45, 1.38, 1.31, 1.21, 1.21, 1.21, 1.21, 1.21, 1.21 ], // V
	resistance: [ 0.14, 0.14, 0.23, 0.31, 0.30, 0.43, 0.52, 0.77, 1.08, 3 ] // Ω
};

/**
 * Reads a table at a point, joining its values with straight lines and holding the end values beyond it.
 *
 * @param {ArrayLike<number>} xs - Rising.
 * @param {ArrayLike<number>} ys
 * @param {number} x
 * @return {number}
 */
export function lookup( xs, ys, x ) {

	const n = xs.length;
	if ( x <= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < n; i ++ ) if ( x <= xs[ i ] ) return ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] );
	return ys[ n - 1 ];

}

/** The cell's voltage with no current flowing, V, after `ah` has been drawn. */
export const emf = ( ah ) => lookup( DISCHARGE.charge, DISCHARGE.emf, ah );

/** The cell's internal resistance, Ω, after `ah` has been drawn. */
export const resistance = ( ah ) => lookup( DISCHARGE.charge, DISCHARGE.resistance, ah );

/**
 * The maker's two lighting tests at 21 °C, volts across one cell against hours of service, read from the drawing of
 * the datasheet: 1.5 Ω (the heavier one) and 2.2 Ω, each to 0.8 V.
 */
export const LIGHTING = [
	{ ohms: 1.5, hours: [ 0, 1.7, 3.3, 5, 6.6, 8.3, 9.9, 11.6, 13.2, 14.9, 16.6 ], volts: [ 1.5, 1.24, 1.17, 1.12, 1.08, 1.05, 1.02, 0.99, 0.95, 0.91, 0.8 ] },
	{ ohms: 2.2, hours: [ 0, 2.6, 5.1, 7.7, 10.2, 12.8, 15.3, 17.9, 20.4, 23, 25.5 ], volts: [ 1.5, 1.27, 1.22, 1.17, 1.13, 1.09, 1.06, 1.03, 0.99, 0.93, 0.8 ] }
];

/** The maker's capacities to 0.8 V on a steady current, A h, read from the datasheet's bars. */
export const CAPACITY = { amps: [ 0.025, 0.1, 0.25, 0.5 ], ah: [ 17.5, 15.3, 12.5, 9.2 ] };
