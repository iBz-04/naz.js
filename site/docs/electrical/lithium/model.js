// The Panasonic NCR18650B, a rechargeable lithium-ion cell of the 18650 size, as one object that every chapter of the
// lithium article starts from, together with the one electrical and thermal model those chapters share.
//
// The outside is built from the maker's dimensions. The inside follows the maker's list of parts, and the turns, bore,
// pin and heights of the winding are measured from published scans of this very cell; the thickness of each layer, the
// sizes of the parts in the cap and a few other details are not published, and every such value below says it is assumed.
//
// Millimetres. The cell stands on its negative end with its axis along +Y: the outside of the can's bottom is at y = 0
// and the top of the positive terminal at y = 64.93, as the torch article's D cell stands.
import { BufferAttribute, BufferGeometry, Group, Path, Shape, Vector3 } from 'naz.js';
import { Section, electronics, getStage, inkedMesh, mix, palette, parts, recolor, sculpt } from 'naz.js/explain';

const TAU = Math.PI * 2;

// --- facts ---------------------------------------------------------------------------------------------------------------

/**
 * The cell's outside and its parts, in millimetres, each with where it comes from: "exact" is printed by the maker,
 * "measured" is read off scans of this cell with the error given, "derived" is worked out from those, and "assumed" has no
 * published value.
 */
export const NCR = {
	name: 'Panasonic NCR18650B',
	height: 64.93, // bare cell, typical, exact
	diameter: 18.2, // bare cell, typical, exact
	maxHeight: 65.10, maxDiameter: 18.25, // bare cell, maximum, exact
	sleeved: { height: 65.3, diameter: 18.5 }, // with the sleeve, maximum, exact
	terminal: { diameter: 7.9, flat: 7.0, rise: 0.7 }, // diameter exact; flat top ±0.2 and height above the crimp ±0.15 measured
	bead: { from: 3.5, to: 3.9, depth: 0.65 }, // the groove below the crimp, measured below the terminal's top, ±0.15
	wall: 0.2, // can wall: measured 0.16 ±0.07 (blurred), and 18650 cans are 0.2 to 0.25, so 0.2 is chosen inside both
	bottom: 0.2, // can bottom, assumed equal to the wall
	corner: 0.7, // outer radius of the can's bottom edge, assumed
	sleeve: 0.1, // assumed: the sleeved maximum less the bare maximum leaves at most 0.125 a side
	sleeveOpening: 4.6, // radius the sleeve folds in to over the top, assumed to clear the 7.9 terminal
	sleeveColor: '#356E62', // the teal-green sleeve the cell is usually sold in, chosen over the maker's white and blue one
	mass: 47.5 // g, exact (the maker's sheets give 47.5 and 48.5; 47.5 is used)
};

/** Heights in the cap and at the bottom, millimetres above the outside of the can's bottom. */
export const STATIONS = {
	top: NCR.height, // top of the positive terminal, exact
	crimp: NCR.height - NCR.terminal.rise, // top of the crimp, measured
	bead: [ NCR.height - NCR.bead.to, NCR.height - NCR.bead.from ], // the flat of the groove, measured
	winding: [ 1.8, NCR.height - 4.9 ], // bottom and top of the winding, measured ±0.3
	// the cap stack, in the order of the generic 18650 section that the scans of this cell match; every thickness assumed
	cover: [ 63.23, 63.63 ], // flange of the top cover, 0.4 thick
	ptc: [ 62.83, 63.23 ], // PTC ring, 0.4 thick
	vent: [ 62.53, 62.83 ], // flange of the scored vent disc, 0.3 thick
	cid: [ 61.75, 62.05 ], // current-interrupt (tag-mounting) disc, 0.3 thick
	gasket: [ 61.55, 64.0 ], // bottom and top of the gasket
	upperInsulator: [ 60.1, 60.4 ], // 0.3 thick
	lowerInsulator: [ 1.45, 1.75 ] // 0.3 thick
};

/**
 * The jelly roll. One composite of four layers is wound from the bore outwards with a pitch of 0.410 mm a turn (measured
 * ±0.01), from a bore 3.3 mm across (measured ±0.2) to an outermost radius of 8.78 mm (measured ±0.1), so that the outer
 * separator makes 17.35 turns and is 0.57 m long, which are the derived turns and length. The split of the pitch into
 * layers is assumed, chosen to add up to it: separator 16 µm, cathode coating 75 µm on each side of 15 µm of aluminium,
 * separator 16 µm, anode coating 97 µm on each side of 10 µm of copper, and 9 µm of slack. Where each layer starts and
 * ends (in turns from the bore) and the widths of the electrodes are assumed too: the cathode is 57.0 mm wide, which the
 * derived cathode area uses, the anode overhangs it by 0.3 mm at each edge, and the separators span the whole measured
 * winding height, 58.23 mm.
 */
export const WINDING = {
	bore: 1.65, outer: 8.78, pitch: 0.410,
	thickness: { separator: 0.016, cathode: 0.075, aluminium: 0.015, anode: 0.097, copper: 0.010, slack: 0.009 },
	turns: { separatorA: [ 0, 17.35 ], separatorB: [ 0, 16.85 ], anode: [ 0.2, 16.4 ], cathode: [ 0.35, 16.25 ] },
	width: { separator: [ 1.8, 60.03 ], anode: [ 2.115, 59.715 ], cathode: [ 2.415, 59.415 ] },
	pin: { radius: 1.25, wall: 0.2, offset: 0.3, ends: [ 2.0, 59.8 ] }, // outer diameter and offset measured ±0.1; wall and ends assumed
	tab: { width: 3, thickness: 0.08 } // both tabs, assumed
};

const W = WINDING, RI = W.bore, B = W.pitch / TAU;
const T = W.thickness;
const OFFSET = { // each layer's inner face, out from the composite's inner face
	separatorA: 0,
	cathodeIn: T.separator,
	aluminium: T.separator + T.cathode,
	cathodeOut: T.separator + T.cathode + T.aluminium,
	separatorB: T.separator + 2 * T.cathode + T.aluminium,
	anodeIn: 2 * T.separator + 2 * T.cathode + T.aluminium,
	copper: 2 * T.separator + 2 * T.cathode + T.aluminium + T.anode,
	anodeOut: 2 * T.separator + 2 * T.cathode + T.aluminium + T.anode + T.copper
};
const THETA_END = W.turns.separatorA[ 1 ] * TAU; // the outer end of the longest layer, where unrolling starts
const R_END = RI + B * THETA_END;

/** Radius of the composite's inner face at winding angle θ, measured from the bore. */
const spiral = ( theta ) => RI + B * theta;

/** Length along the composite's inner face between two winding angles, mm. */
const arcLength = ( a, b, n = 0 ) => ( ( spiral( b ) + n ) ** 2 - ( spiral( a ) + n ) ** 2 ) / ( 2 * B );

/** The winding angle, from the bore, at which a length `s` of the composite's inner face has been wound. */
const angleAt = ( s ) => ( Math.sqrt( RI * RI + 2 * B * s ) - RI ) / B;

const cathodeTurns = W.turns.cathode.map( ( n ) => n * TAU ), anodeTurns = W.turns.anode.map( ( n ) => n * TAU );
const cathodeMid = OFFSET.cathodeIn + T.cathode + T.aluminium / 2, cathodeWidth = W.width.cathode[ 1 ] - W.width.cathode[ 0 ];
/** The cathode tab sits halfway along the cathode (its place there is published, the exact point is not). */
const THETA_TAB = angleAt( ( arcLength( 0, cathodeTurns[ 0 ] ) + arcLength( 0, cathodeTurns[ 1 ] ) ) / 2 );

/**
 * What the model's winding adds up to, worked out from `WINDING`: the separator's length and turns, which are the
 * sheet's derived 0.57 m and 17.4 turns, and the electrodes' own lengths and areas, which follow from the assumed ends.
 */
export const ROLL = {
	length: arcLength( 0, THETA_END, T.separator / 2 ), // mm
	turns: W.turns.separatorA[ 1 ],
	width: W.width.separator[ 1 ] - W.width.separator[ 0 ],
	cathodeLength: arcLength( cathodeTurns[ 0 ], cathodeTurns[ 1 ], cathodeMid ),
	anodeLength: arcLength( anodeTurns[ 0 ], anodeTurns[ 1 ], OFFSET.copper ),
	cathodeWidth,
	get area() { // one side of the separator ribbon, cm²

		return this.length * this.width / 100;

	},
	get cathodeArea() { // one side of the cathode, cm²

		return this.cathodeLength * this.cathodeWidth / 100;

	}
};

// --- the electrical and thermal model --------------------------------------------------------------------------------------

/** The maker's ratings, exact. Currents in amps, voltages in volts, capacities in milliamp hours, times in hours. */
export const RATINGS = {
	nominal: 3.6, charge: 4.20, cutoff: 2.50,
	capacity: { rated: 3200, min: 3250, typical: 3350 },
	chargeCurrent: 1.625, chargeHours: 4.0, taper: 0.065,
	chargeTemperature: [ 0, 45 ], coldCharge: { below: 10, rate: 0.25 }, // below 10 °C charge at 0.25 C
	dischargeTemperature: [ - 20, 60 ], storageTemperature: [ - 20, 50 ],
	energyDensity: { volume: 676, mass: 243 }, // Wh/l and Wh/kg
	maxCurrent: 6.5 // the highest printed curve, 2 C; the maker prints no continuous limit
};

/** Charge that counts as full when the state of charge is worked out, the 0.2 C capacity to 2.5 V, A h. */
export const CAPACITY = 3.31;

/**
 * Amounts worked out from the ratings, derived: one full discharge of the typical 3350 mAh moves 12,060 C, which is
 * 0.125 mol, 7.5 × 10²² lithium ions or 0.87 g of lithium; at least 9.0 g of graphite holds them; the energy delivered at
 * 0.2, 0.5, 1 and 2 C, Wh, and the mean voltage of each discharge; 43 kJ stored when full; the can's surface, m².
 */
export const AMOUNTS = {
	coulombs: 12060, moles: 0.125, ions: 7.5e22, lithium: 0.87, graphite: 9.0,
	rates: [ 0.2, 0.5, 1, 2 ], energy: [ 11.9, 11.4, 11.1, 10.5 ], meanVolts: [ 3.59, 3.51, 3.39, 3.19 ],
	stored: 43e3, surface: 0.0042
};

/**
 * Open-circuit voltage against state of charge, derived: the maker's 0.2 C discharge with the 0.045 V of its resistive drop
 * added back, ±0.03 V. A rested curve is not published. The point at 0 is the 2.50 V cut-off with the same drop added, and
 * the last one carries the top slope on to 4.20 V, so that a charge can end: the maker's charges put in 3375 mAh, 2 % more
 * than the 3310 mAh counted as full here.
 */
export const OCV = {
	soc: [ 0, 0.02, 0.05, 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 0.95, 1, 1.02 ],
	volts: [ 2.55, 2.86, 3.10, 3.27, 3.43, 3.52, 3.58, 3.65, 3.74, 3.83, 3.93, 4.04, 4.09, 4.17, 4.20 ]
};

/**
 * The cell's total resistance, the fast drop and the slower polarisation together, at 25 °C: ohms against charge already
 * drawn, mAh, held at the ends, derived from the maker's 0.2 C and 1 C curves at equal charge (the 2 C curve gives a little
 * less, 67 to 80 mΩ, because the cell warms). `temperature` keeps what the maker's 1 C curves give at 500 mAh against the
 * temperature of the air, °C, derived the same way while the cell warms itself, for checking the model against.
 */
export const RESISTANCE = {
	drawn: [ 500, 1000, 2000 ],
	ohms: [ 0.071, 0.072, 0.082 ],
	temperature: { celsius: [ - 20, - 10, 0, 25 ], ohms: [ 0.19, 0.145, 0.115, 0.067 ] }
};

/**
 * How many times the 25 °C resistance the cell has at its own temperature, °C, tuned: steep in the cold, as charge moves
 * across the electrodes' surfaces more slowly, and mild above 25 °C, as the maker's 40 °C curve shows. With the heat model
 * below it reproduces the maker's 1 C curves from −20 to 40 °C, with the dip at the start of the cold ones and their
 * recovery as the cell warms itself, to within about 0.1 V, and the rate curves at 25 °C to within about 0.03 V.
 */
export const WARMTH = { celsius: [ - 20, - 10, 0, 25, 40 ], factor: [ 7.2, 4.4, 2.75, 1, 0.87 ] };

const _lnWarmth = WARMTH.factor.map( Math.log );

/**
 * How the resistance is split, assumed: half is the drop that comes at once (0.035 Ω at 25 °C, inside the 15 to 37 mΩ that
 * impedance gives cells of this kind), half the polarisation that builds up with a time constant of 30 s.
 */
export const SPLIT = { r0: 0.5, tau: 30 };

/**
 * Heat: the cell's mass, kg (exact), its specific heat, J/(kg K) (assumed), the can's surface, m² (derived), and the
 * coefficient of heat loss to the air, W/(m² K), tuned so that a 2 C discharge warms the cell by about 20 K in half an hour,
 * inside the 5 to 24 K measured on 18650 cells at that rate.
 */
export const THERMAL = { mass: 0.0475, heat: 950, area: 0.0042, loss: 35 };

/**
 * The maker's discharge curves at 25 °C, volts against charge drawn, mAh, read off the drawing with an error of about
 * 0.005 V and 10 mAh; each curve's first point is the instant the load comes on, and `end` is where it reaches 2.50 V.
 */
export const DISCHARGE = {
	drawn: [ 0, 100, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3100, 3200, 3250 ],
	curves: [
		{ rate: 0.2, amps: 0.65, end: 3310, volts: [ 4.13, 4.069, 4.025, 3.937, 3.854, 3.785, 3.715, 3.644, 3.584, 3.534, 3.488, 3.430, 3.350, 3.213, 3.121, 2.949, 2.804 ] },
		{ rate: 0.5, amps: 1.625, end: 3250, volts: [ 4.02, 3.987, 3.945, 3.857, 3.774, 3.705, 3.632, 3.555, 3.494, 3.436, 3.379, 3.315, 3.224, 3.043, 2.905, 2.663, NaN ] },
		{ rate: 1, amps: 3.25, end: 3280, volts: [ 3.92, 3.872, 3.831, 3.752, 3.671, 3.597, 3.519, 3.442, 3.377, 3.320, 3.262, 3.194, 3.100, 2.950, 2.849, 2.697, 2.592 ] },
		{ rate: 2, amps: 6.5, end: 3290, volts: [ 3.69, 3.632, 3.607, 3.545, 3.469, 3.395, 3.315, 3.235, 3.163, 3.100, 3.036, 2.965, 2.882, 2.783, 2.726, 2.644, 2.580 ] }
	]
};

/** The maker's discharge curves at 1 C and five temperatures, the same way; `energy` is derived, Wh. */
export const COLD = {
	drawn: [ 0, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 2750, 3000 ],
	curves: [
		{ celsius: 40, end: 3350, energy: 11.5, volts: [ 4.08, 3.918, 3.870, 3.781, 3.698, 3.624, 3.474, 3.353, 3.244, 3.168, 3.069 ] },
		{ celsius: 25, end: 3280, energy: 11.1, volts: [ 4.07, 3.872, 3.830, 3.751, 3.670, 3.596, 3.442, 3.320, 3.193, 3.100, 2.950 ] },
		{ celsius: 0, end: 3010, energy: 9.8, volts: [ 3.89, 3.587, 3.624, 3.607, 3.547, 3.475, 3.308, 3.153, 2.968, 2.810, NaN ] },
		{ celsius: - 10, end: 2880, energy: 9.1, volts: [ 3.32, 3.370, 3.482, 3.507, 3.459, 3.385, 3.207, 3.030, 2.808, 2.634, NaN ] },
		{ celsius: - 20, end: 2590, energy: 7.8, volts: [ 2.61, 2.929, 3.276, 3.354, 3.313, 3.232, 3.045, 2.841, 2.549, NaN, NaN ] }
	]
};

/**
 * The maker's charge at 25 °C, constant 1.625 A to 4.20 V and then 4.20 V until 65 mA, read the same way: volts, mA and
 * mAh against minutes; and when the constant current ends at 0, 25 and 45 °C, with the capacity at that moment and at the end.
 */
export const CHARGE = {
	minutes: [ 0.5, 2, 5, 10, 20, 30, 45, 60, 75, 90, 100, 105, 110, 115, 120, 150, 170, 180 ],
	volts: [ 3.31, 3.45, 3.53, 3.55, 3.62, 3.68, 3.75, 3.84, 3.95, 4.07, 4.14, 4.18, 4.20, 4.20, 4.20, 4.20, 4.20, 4.20 ],
	milliamps: [ 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1266, 865, 624, 190, 107, 75 ],
	mah: [ 14, 54, 134, 273, 541, 813, 1219, 1625, 2030, 2438, 2709, 2843, 2968, 3056, 3120, 3317, 3361, 3375 ],
	switch: [
		{ celsius: 0, minutes: 93.6, mah: 2535, at120: 378, final: 3050 },
		{ celsius: 25, minutes: 106.5, mah: 2885, at120: 624, final: 3379 },
		{ celsius: 45, minutes: 106, mah: 2870, at120: 688, final: 3270 }
	]
};

/** The maker's cycle-life curve: capacity, mAh, against cycles (charge 0.5 C, discharge 1 C, 25 °C), read ±15 mAh. */
export const CYCLES = {
	cycles: [ 0, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500 ],
	mah: [ 3290, 3178, 3112, 2990, 2862, 2743, 2651, 2559, 2474, 2388, 2322, 2257 ]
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

/**
 * Open-circuit voltage, V.
 *
 * @param {number} soc - State of charge, 0 to 1 (up to 1.02 at the end of a charge).
 * @return {number}
 */
export const ocv = ( soc ) => lookup( OCV.soc, OCV.volts, soc );

/**
 * The cell's total resistance, Ω, at a state of charge and at the cell's own temperature: the 25 °C value times `WARMTH`.
 *
 * @param {number} soc - 0 to 1.
 * @param {number} [celsius=25]
 * @return {number}
 */
export function resistance( soc, celsius = 25 ) {

	return lookup( RESISTANCE.drawn, RESISTANCE.ohms, ( 1 - soc ) * CAPACITY * 1000 ) * Math.exp( lookup( WARMTH.celsius, _lnWarmth, celsius ) );

}

/**
 * Capacity after a number of full cycles at the maker's conditions, mAh, from a fit to the maker's curve (11 mAh rms).
 *
 * @param {number} cycles
 * @return {number}
 */
export const capacityAfter = ( cycles ) => 3298 - 11.35 * Math.pow( Math.max( 0, cycles ), 0.73 );

/**
 * A cell's state for `simulate`: full and at 25 °C unless told otherwise.
 *
 * @param {Object} [o]
 * @param {number} [o.soc=1]
 * @param {number} [o.celsius=25]
 * @return {{soc: number, v1: number, temperature: number, voltage: number, current: number, heat: number, resistance: number}}
 */
export function cellState( { soc = 1, celsius = 25 } = {} ) {

	return { soc, v1: 0, temperature: celsius, voltage: ocv( soc ), current: 0, heat: 0, resistance: resistance( soc, celsius ) };

}

/**
 * Advances the cell by one step: V = OCV(SOC) − I R0 − V1, with dV1/dt = I/C1 − V1/(R1 C1), the charge counted out of the
 * state of charge, and the cell warmed by I² R0 + V1²/R1 and cooled through its can, m c dT/dt = heat − h A (T − Tair);
 * the resistance follows the temperature, which is what lets a cold cell recover as it warms. Creates nothing.
 *
 * @param {Object} state - From `cellState`; changed in place.
 * @param {number} current - Amps, positive while the cell delivers, negative while it is charged.
 * @param {number} dt - Seconds; up to a few seconds keeps it accurate.
 * @param {number} [air=25] - Temperature round the cell, °C.
 * @return {Object} The same state, with `voltage`, `current`, `heat` (W) and `resistance` (Ω) of this step.
 */
export function simulate( state, current, dt, air = 25 ) {

	const R = resistance( state.soc, state.temperature ), r0 = R * SPLIT.r0, r1 = R - r0, decay = Math.exp( - dt / SPLIT.tau );
	state.v1 = state.v1 * decay + current * r1 * ( 1 - decay );
	state.soc = Math.min( 1.02, Math.max( 0, state.soc - current * dt / ( CAPACITY * 3600 ) ) );
	state.heat = current * current * r0 + state.v1 * state.v1 / r1;
	const th = THERMAL;
	state.temperature += ( state.heat - th.loss * th.area * ( state.temperature - air ) ) / ( th.mass * th.heat ) * dt;
	state.current = current;
	state.resistance = R;
	state.voltage = ocv( state.soc ) - current * r0 - state.v1;
	return state;

}

/**
 * The current a constant-current, constant-voltage charger drives into the cell now: the set current while the terminal
 * voltage is below the limit, then whatever current holds it at the limit, I = (OCV − V1 − Vmax) / R0.
 *
 * @param {Object} state - From `cellState`.
 * @param {number} [limit=1.625] - Amps.
 * @param {number} [vmax=4.2]
 * @return {number} Negative amps, in the sign `simulate` takes.
 */
export function chargerCurrent( state, limit = RATINGS.chargeCurrent, vmax = RATINGS.charge ) {

	const r0 = resistance( state.soc, state.temperature ) * SPLIT.r0;
	return Math.max( - limit, Math.min( 0, ( ocv( state.soc ) - state.v1 - vmax ) / r0 ) );

}

// --- construction helpers ----------------------------------------------------------------------------------------------------

/**
 * Puts a closed profile in the order `parts.revolve` needs for its faces to look outwards.
 *
 * @param {Array<Array<number>>} profile - [ radius, y ] points.
 * @return {Array<Array<number>>}
 */
function counterClockwise( profile ) {

	let area = 0;
	for ( let i = 0; i < profile.length; i ++ ) {

		const p = profile[ i ], q = profile[ ( i + 1 ) % profile.length ];
		area += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];

	}

	return area < 0 ? profile.slice().reverse() : profile;

}

/**
 * Points along a circular arc in the profile plane, [ radius, y ], from angle `a0` to `a1` (radians from +r towards +y).
 *
 * @param {number} cr
 * @param {number} cy
 * @param {number} rad
 * @param {number} a0
 * @param {number} a1
 * @param {number} [n=8]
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
 * A sheet of even thickness bent along a path in the profile plane, as the closed outline a revolved solid needs. A path
 * that starts on the axis keeps that end on the axis, so that the sheet closes over it.
 *
 * @param {Array<Array<number>>} path - [ radius, y ] points along the middle of the sheet.
 * @param {number} t - Thickness.
 * @return {Array<Array<number>>}
 */
function sheet( path, t ) {

	const left = [], right = [], n = path.length;
	for ( let i = 0; i < n; i ++ ) {

		const a = path[ Math.max( 0, i - 1 ) ], b = path[ Math.min( n - 1, i + 1 ) ];
		const dx = b[ 0 ] - a[ 0 ], dy = b[ 1 ] - a[ 1 ], l = Math.hypot( dx, dy ) || 1, nx = - dy / l, ny = dx / l;
		const onAxis = path[ i ][ 0 ] === 0 && ( i === 0 || i === n - 1 );
		left.push( [ onAxis ? 0 : path[ i ][ 0 ] + nx * t / 2, path[ i ][ 1 ] + ny * t / 2 ] );
		right.push( [ onAxis ? 0 : path[ i ][ 0 ] - nx * t / 2, path[ i ][ 1 ] - ny * t / 2 ] );

	}

	return counterClockwise( left.concat( right.reverse() ) );

}

/**
 * A solid of revolution about the cell's axis from a closed [ radius, y ] profile; a profile that does not start on the
 * axis is closed back to its first point.
 *
 * @param {Array<Array<number>>} profile
 * @param {number} [segments=96]
 * @return {BufferGeometry}
 */
function turned( profile, segments = 96 ) {

	profile = counterClockwise( profile );
	const a = profile[ 0 ], z = profile[ profile.length - 1 ];
	if ( a[ 0 ] > 0 && ( a[ 0 ] !== z[ 0 ] || a[ 1 ] !== z[ 1 ] ) ) profile = [ ...profile, a ];
	return parts.revolve( profile, segments );

}

/**
 * A flat disc square to the axis with holes through it.
 *
 * @param {number} radius
 * @param {number} y0 - Underside.
 * @param {number} y1 - Top.
 * @param {Array<Path>} holes - Drawn in the plane, x along the model's X and y along its −Z.
 * @return {BufferGeometry}
 */
function disc( radius, y0, y1, holes ) {

	const shape = new Shape().absarc( 0, 0, radius, 0, TAU, false );
	for ( const h of holes ) shape.holes.push( h );
	return parts.extrude( shape, y1 - y0, { curveSegments: 48 } ).rotateX( - Math.PI / 2 ).translate( 0, ( y0 + y1 ) / 2, 0 );

}

/** A round hole for `disc`. */
const hole = ( r, x = 0, y = 0 ) => new Path().absarc( x, y, r, 0, TAU, true );

/**
 * A strip of rectangular section bent along a path, such as a tab.
 *
 * @param {Array<Array<number>>} pts - Centre line, [ x, y, z ].
 * @param {Array<number>} across - Direction of the strip's width, square to the path.
 * @param {number} width
 * @param {number} thickness
 * @return {BufferGeometry}
 */
function band( pts, across, width, thickness ) {

	const Wd = sculpt.unit( across ), rings = [];
	for ( let i = 0; i < pts.length; i ++ ) {

		const t = sculpt.unit( sculpt.sub( pts[ Math.min( i + 1, pts.length - 1 ) ], pts[ Math.max( i - 1, 0 ) ] ) ), N = sculpt.unit( sculpt.cross( Wd, t ) ), p = pts[ i ];
		const a = width / 2, b = thickness / 2;
		rings.push( [ sculpt.add( sculpt.add( p, Wd, a ), N, b ), sculpt.add( sculpt.add( p, Wd, - a ), N, b ), sculpt.add( sculpt.add( p, Wd, - a ), N, - b ), sculpt.add( sculpt.add( p, Wd, a ), N, - b ) ] );

	}

	return outward( sculpt.loft( rings, { crease: 50 } ) );

}

/**
 * Turns a triangle soup inside out if its faces look inwards.
 *
 * @param {BufferGeometry} g - Not indexed.
 * @return {BufferGeometry}
 */
function outward( g ) {

	const p = g.attributes.position.array;
	let volume = 0;
	for ( let i = 0; i < p.length; i += 9 ) volume += p[ i ] * ( p[ i + 4 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 7 ] ) - p[ i + 1 ] * ( p[ i + 3 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 6 ] ) + p[ i + 2 ] * ( p[ i + 3 ] * p[ i + 7 ] - p[ i + 4 ] * p[ i + 6 ] );
	if ( volume >= 0 ) return g;
	const n = g.attributes.normal ? g.attributes.normal.array : null;
	for ( const a of n ? [ p, n ] : [ p ] ) for ( let i = 0; i < a.length; i += 9 ) for ( let c = 0; c < 3; c ++ ) {

		const t = a[ i + 3 + c ];
		a[ i + 3 + c ] = a[ i + 6 + c ];
		a[ i + 6 + c ] = t;

	}

	if ( n ) for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}

// --- the winding as ribbons that can be unrolled -----------------------------------------------------------------------------

const _a = { x: 0, z: 0, nx: 0, nz: 0, tx: 0, tz: 0, shift: 0 }, _b = { x: 0, z: 0, nx: 0, nz: 0, tx: 0, tz: 0, shift: 0 };

/**
 * Where a point of the winding is, in the plane square to the axis, for a pose of the unrolling. The roll rolls like a carpet
 * along a floor below it, laying the ribbon flat behind it: the outer end stays at x = 0 on the floor, the part still wound
 * has turned by the angle it has rolled, and its middle has moved along by the length laid and sunk as it has thinned.
 *
 * @param {number} theta - Winding angle from the bore.
 * @param {number} n - Distance out from the composite's inner face, mm.
 * @param {number} k - Which layer, 0 to 3, for spreading them apart once laid flat.
 * @param {{laid: number, radius: number, theta: number, spread: number}} P - The length laid flat, the radius left on the
 *     roll at the floor, the winding angle there, and how far the layers spread apart once flat.
 * @param {Object} out - Receives x, z, the outward normal nx, nz, the direction of rising θ, tx, tz, and `shift`, how far
 *     the layer has moved along −Y as it fans out from the layers above it.
 * @return {Object} out
 */
function place( theta, n, k, P, out ) {

	const r = spiral( theta ), floor = - R_END;
	if ( theta <= P.theta ) {

		const a = P.theta - theta, s = Math.sin( a ), c = Math.cos( a ), R = r + n;
		out.x = P.laid + R * s;
		out.z = floor + P.radius - R * c;
		out.nx = s;
		out.nz = - c;
		out.tx = - c;
		out.tz = - s;
		out.shift = 0;

	} else {

		const d = ( r * r - P.radius * P.radius ) / ( 2 * B ), ramp = Math.min( 1, d / 25 ), fan = k * P.spread * ramp * ramp * ( 3 - 2 * ramp );
		out.x = P.laid - d;
		out.z = floor - n - fan * 0.15;
		out.shift = fan;
		out.nx = 0;
		out.nz = - 1;
		out.tx = - 1;
		out.tz = 0;

	}

	return out;

}

/**
 * Long, thin layers of the winding in one geometry, each a closed box of rectangular section that follows the spiral, laid
 * out so that `fill` can move every vertex in place as the roll unwinds, creating nothing.
 */
class Ribbons {

	/**
	 * @param {Array<{n0: number, n1: number, from: number, to: number, y0: number, y1: number, k: number}>} specs - Inner and
	 *     outer distance from the composite's inner face, first and last winding angle, lower and upper edge, and layer index.
	 * @param {number} perTurn - Samples a turn.
	 * @param {Object} pose - Where the unrolling has got to, as `place` takes it; read on every `fill`.
	 */
	constructor( specs, perTurn, pose ) {

		let vertices = 0, indices = 0;
		for ( const s of specs ) {

			s.count = Math.max( 2, Math.ceil( ( s.to - s.from ) / TAU * perTurn ) );
			s.base = vertices;
			vertices += 8 * ( s.count + 1 ) + 8;
			indices += 24 * s.count + 12;

		}

		this.specs = specs;
		this.pose = pose;
		this.position = new Float32Array( vertices * 3 );
		this.normal = new Float32Array( vertices * 3 );
		const g = this.geometry = new BufferGeometry();
		g.setAttribute( 'position', new BufferAttribute( this.position, 3 ) );
		g.setAttribute( 'normal', new BufferAttribute( this.normal, 3 ) );
		this.fill();
		// each face of each ribbon is a strip of quads between consecutive samples; its triangles are laid so that they face
		// the way its normals point, checked on the first one
		const index = new Uint32Array( indices ), p = this.position, nrm = this.normal;
		let m = 0;
		const facing = ( a, b, c ) => {

			const ux = p[ b * 3 ] - p[ a * 3 ], uy = p[ b * 3 + 1 ] - p[ a * 3 + 1 ], uz = p[ b * 3 + 2 ] - p[ a * 3 + 2 ];
			const vx = p[ c * 3 ] - p[ a * 3 ], vy = p[ c * 3 + 1 ] - p[ a * 3 + 1 ], vz = p[ c * 3 + 2 ] - p[ a * 3 + 2 ];
			return ( uy * vz - uz * vy ) * nrm[ a * 3 ] + ( uz * vx - ux * vz ) * nrm[ a * 3 + 1 ] + ( ux * vy - uy * vx ) * nrm[ a * 3 + 2 ] >= 0;

		};

		for ( const s of specs ) {

			for ( const [ j0, j1 ] of [[ 0, 1 ], [ 2, 3 ], [ 4, 5 ], [ 6, 7 ]] ) {

				const v = ( i, j ) => s.base + i * 8 + j, flip = ! facing( v( 0, j0 ), v( 1, j0 ), v( 1, j1 ) );
				for ( let i = 0; i < s.count; i ++ ) {

					const a = v( i, j0 ), b = v( i + 1, j0 ), c = v( i + 1, j1 ), d = v( i, j1 );
					if ( flip ) index.set( [ a, c, b, a, d, c ], m );
					else index.set( [ a, b, c, a, c, d ], m );
					m += 6;

				}

			}

			for ( const cap of [ 0, 4 ] ) {

				const o = s.base + 8 * ( s.count + 1 ) + cap, flip = ! facing( o, o + 1, o + 2 );
				index.set( flip ? [ o, o + 2, o + 1, o, o + 3, o + 2 ] : [ o, o + 1, o + 2, o, o + 2, o + 3 ], m );
				m += 6;

			}

		}

		g.setIndex( new BufferAttribute( index, 1 ) );
		g.userData.creased = true; // the outline follows these normals and this very geometry, so it moves with the ribbons

	}

	/** Writes every vertex and normal for the present pose. */
	fill() {

		const p = this.position, nrm = this.normal, pose = this.pose;
		const put = ( v, x, y, z, nx, ny, nz ) => {

			p[ v * 3 ] = x;
			p[ v * 3 + 1 ] = y;
			p[ v * 3 + 2 ] = z;
			nrm[ v * 3 ] = nx;
			nrm[ v * 3 + 1 ] = ny;
			nrm[ v * 3 + 2 ] = nz;

		};

		for ( const s of this.specs ) {

			const { n0, n1, k, count, base } = s;
			for ( let i = 0; i <= count; i ++ ) {

				const theta = s.from + ( s.to - s.from ) * i / count, A = place( theta, n0, k, pose, _a ), Bq = place( theta, n1, k, pose, _b ), v = base + i * 8;
				const y0 = s.y0 - A.shift, y1 = s.y1 - A.shift;
				put( v, A.x, y0, A.z, - A.nx, 0, - A.nz );
				put( v + 1, A.x, y1, A.z, - A.nx, 0, - A.nz );
				put( v + 2, Bq.x, y0, Bq.z, Bq.nx, 0, Bq.nz );
				put( v + 3, Bq.x, y1, Bq.z, Bq.nx, 0, Bq.nz );
				put( v + 4, A.x, y0, A.z, 0, - 1, 0 );
				put( v + 5, Bq.x, y0, Bq.z, 0, - 1, 0 );
				put( v + 6, A.x, y1, A.z, 0, 1, 0 );
				put( v + 7, Bq.x, y1, Bq.z, 0, 1, 0 );
				if ( i === 0 || i === count ) {

					const o = base + 8 * ( count + 1 ) + ( i === 0 ? 0 : 4 ), sign = i === 0 ? - 1 : 1, tx = sign * A.tx, tz = sign * A.tz;
					put( o, A.x, y0, A.z, tx, 0, tz );
					put( o + 1, Bq.x, y0, Bq.z, tx, 0, tz );
					put( o + 2, Bq.x, y1, Bq.z, tx, 0, tz );
					put( o + 3, A.x, y1, A.z, tx, 0, tz );

				}

			}

		}

		this.geometry.attributes.position.needsUpdate = true;
		this.geometry.attributes.normal.needsUpdate = true;

	}

}

// --- the model ---------------------------------------------------------------------------------------------------------------

/**
 * Every part, by name: what it is, where its shape comes from, and the number the maker gives it in its labelled drawing
 * of the cell (0 where it gives none).
 */
export const PARTS = {
	sleeve: { name: 'sleeve', source: 'printed size; thickness assumed', number: 0 },
	can: { name: 'can, the negative pole', source: 'maker’s size; wall measured', number: 8 },
	cover: { name: 'top cover, the positive pole', source: 'maker’s size; gas holes assumed', number: 1 },
	ptc: { name: 'PTC ring', source: 'named by the maker; size assumed', number: 2 },
	vent: { name: 'scored vent disc', source: 'order of the stack; size assumed', number: 11 },
	cid: { name: 'current-interrupt disc', source: 'named by the maker; size assumed', number: 10 },
	gasket: { name: 'gasket', source: 'named by the maker; shape assumed', number: 3 },
	upperInsulator: { name: 'upper insulator', source: 'named by the maker; size assumed', number: 5 },
	lowerInsulator: { name: 'lower insulator', source: 'named by the maker; size assumed', number: 5 },
	cathodeTab: { name: 'aluminium cathode tab', source: 'place published; size assumed', number: 4 },
	anodeTab: { name: 'nickel anode tab', source: 'place published; size assumed', number: 0 },
	pin: { name: 'centre pin', source: 'measured from scans', number: 0 },
	separator: { name: 'separator', source: 'thickness assumed', number: 9 },
	cathode: { name: 'cathode, nickel oxide', source: 'thickness assumed', number: 6 },
	aluminium: { name: 'aluminium foil', source: 'thickness assumed', number: 0 },
	anode: { name: 'anode, graphite', source: 'thickness assumed', number: 7 },
	copper: { name: 'copper foil', source: 'thickness assumed', number: 0 }
};

/** How far each group moves along the axis when the cell is fully taken apart, mm; the jelly roll stays where it is. */
export const APART = { sleeve: - 76, can: - 76, lowerInsulator: - 8, roll: 0, upperInsulator: 5, gasket: 12, cid: 17, vent: 21, ptc: 25, cover: 29 };

/** Each part the cut opens, with the angle and spacing of its hatching and whether its contour is inked; the layers of the
 * winding are too thin for either, so their cut faces are left plain. */
const HATCH = [[ 'sleeve', 45, 0.3, true ], [ 'can', - 45, 0.4, true ], [ 'cover', 45, 0.4, true ], [ 'ptc', - 45, 0.4, true ], [ 'vent', 45, 0.4, true ],
	[ 'cid', - 45, 0.4, true ], [ 'gasket', 45, 0.5, true ], [ 'upperInsulator', - 45, 0.4, true ], [ 'lowerInsulator', - 45, 0.4, true ], [ 'pin', 45, 0.4, true ],
	[ 'cathodeTab', 45, 0.3, true ], [ 'anodeTab', 45, 0.3, true ],
	[ 'separator', 45, 0.3, false ], [ 'cathode', - 45, 0.3, false ], [ 'aluminium', 45, 0.3, false ], [ 'anode', 45, 0.3, false ], [ 'copper', - 45, 0.3, false ]];

const _n = /*@__PURE__*/ new Vector3(), _p = /*@__PURE__*/ new Vector3();

/**
 * The model. Everything hangs from `root`; the groups move apart along the axis with `explode`, the winding unrolls into
 * its flat ribbon with `unroll`, the cell opens with `cut`, and `state` tints the electrodes by the state of charge.
 *
 * @example
 * const cell = new CellModel();
 * scene.add( cell.root );
 * cell.cut( 'along' ).state( 0.6 );
 * // in draw, after the root's world matrix is current
 * cell.update();
 */
export class CellModel {

	/**
	 * @param {Object} [o]
	 * @param {Object<string, string>} [o.colors] - Colour of any part by name, in place of the defaults.
	 * @param {number} [o.perTurn=72] - Samples a turn of the winding.
	 */
	constructor( { colors = {}, perTurn = 72 } = {} ) {

		const P = palette();
		const C = this.colors = Object.assign( {
			sleeve: NCR.sleeveColor, can: '#C9CED4', cover: '#D9DCDF', ptc: '#5E5A55', vent: '#C2C7CC', cid: '#B9BEC4', gasket: '#3E4146',
			upperInsulator: '#E6E0D2', lowerInsulator: '#E6E0D2', pin: '#B5BAC0', cathodeTab: '#D3D7DB', anodeTab: '#B9B3A4',
			separator: '#EDEBE4', cathode: P.c3, aluminium: '#D6D9DC', anode: P.c2, copper: '#C98A5B'
		}, colors );
		const small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name, as in `PARTS`. */
		this.meshes = {};
		/** The groups that move apart along the axis, in the order the cell is put together from the bottom up. */
		this.groups = {};
		for ( const key of Object.keys( APART ) ) root.add( this.groups[ key ] = new Group() );
		const G = this.groups, M = this.meshes, add = ( group, name, mesh ) => {

			mesh.name = name;
			G[ group ].add( mesh );
			M[ name ] = mesh;
			return mesh;

		};

		const S = STATIONS, H = NCR.height, w = NCR.wall, R = NCR.diameter / 2, mid = R - w / 2;
		const bead = ( y0, y1, from, to, n = 6 ) => {

			const out = [];
			for ( let i = 1; i <= n; i ++ ) {

				const s = i / n, e = s * s * ( 3 - 2 * s );
				out.push( [ mid - NCR.bead.depth * ( from + ( to - from ) * e ), y0 + ( y1 - y0 ) * s ] );

			}

			return out;

		};

		// --- the can: a drawn cup with a rounded bottom edge, the bead pressed into it and its rim crimped over the gasket
		const [ g0, g1 ] = S.bead, crimpC = [ 8.62, S.crimp - w / 2 - 0.38 ];
		const canPath = [
			[ 0, w / 2 ], [ R - NCR.corner, w / 2 ], ...arc( R - NCR.corner, NCR.corner, NCR.corner - w / 2, - Math.PI / 2, 0, 8 ).slice( 1 ),
			[ mid, g0 - 0.43 ], ...bead( g0 - 0.43, g0, 0, 1 ), [ mid - NCR.bead.depth, g1 ], ...bead( g1, g1 + 0.42, 1, 0 ),
			[ mid, crimpC[ 1 ] ], ...arc( crimpC[ 0 ], crimpC[ 1 ], mid - crimpC[ 0 ], 0, Math.PI / 2, 8 ).slice( 1 ), [ 7.6, S.crimp - w / 2 ], [ 7.35, S.crimp - w / 2 - 0.08 ]
		];
		add( 'can', 'can', part( turned( sheet( canPath, w ) ), C.can ) );

		// --- the sleeve: a shrunk tube over the can, folded under its bottom edge and over the crimp
		const sm = R + NCR.sleeve / 2, so = NCR.corner + NCR.sleeve / 2;
		const sleevePath = [
			[ 7.4, - NCR.sleeve / 2 ], [ R - NCR.corner, - NCR.sleeve / 2 ], ...arc( R - NCR.corner, NCR.corner, so, - Math.PI / 2, 0, 8 ).slice( 1 ),
			[ sm, crimpC[ 1 ] ], ...arc( crimpC[ 0 ], crimpC[ 1 ], sm - crimpC[ 0 ], 0, Math.PI / 2, 8 ).slice( 1 ), [ NCR.sleeveOpening, S.crimp + NCR.sleeve / 2 ]
		];
		add( 'sleeve', 'sleeve', part( turned( sheet( sleevePath, NCR.sleeve ) ), C.sleeve ) );

		// --- the top cover: a flange in the gasket and the terminal pressed up from it, with gas holes round its side
		const t = 0.4, top = H - t / 2, flange = ( S.cover[ 0 ] + S.cover[ 1 ] ) / 2, side = NCR.terminal.diameter / 2 - t / 2, corner = ( NCR.terminal.diameter - NCR.terminal.flat ) / 2;
		const holes = [ 63.95, 64.38 ], gap = 1.2 / side, cover = [
			turned( sheet( [[ 0, top ], [ side - corner + t / 2, top ], ...arc( side - corner + t / 2, top - corner + t / 2, corner - t / 2, Math.PI / 2, 0, 6 ).slice( 1 ), [ side, holes[ 1 ] ]], t ) ),
			turned( sheet( [[ side, holes[ 0 ] ], ...arc( side + 0.45, flange + 0.45, 0.45, Math.PI, Math.PI * 1.5, 6 ), [ 8.4, flange ]], t ) )
		];
		for ( let i = 0; i < 4; i ++ ) cover.push( parts.revolveArc( sheet( [[ side, holes[ 1 ] ], [ side, holes[ 0 ] ]], t ), i * TAU / 4 + gap / 2, ( i + 1 ) * TAU / 4 - gap / 2, 12 ) );
		add( 'cover', 'cover', part( electronics.fuse( cover ), C.cover ) );

		// --- the PTC ring, the vent disc dished down to the current-interrupt disc, and the gasket that holds them
		add( 'ptc', 'ptc', part( turned( [[ 4.6, S.ptc[ 0 ] ], [ 8.4, S.ptc[ 0 ] ], [ 8.4, S.ptc[ 1 ] ], [ 4.6, S.ptc[ 1 ] ]] ), C.ptc, small ) );
		const vm = ( S.vent[ 0 ] + S.vent[ 1 ] ) / 2;
		add( 'vent', 'vent', part( turned( sheet( [[ 0, S.cid[ 1 ] + 0.15 ], [ 1.2, S.cid[ 1 ] + 0.15 ], [ 1.6, S.cid[ 1 ] + 0.19 ], [ 4.6, vm - 0.04 ], [ 5.2, vm ], [ 8.4, vm ]], 0.3 ) ), C.vent ) );
		add( 'cid', 'cid', part( turned( [[ 0, S.cid[ 0 ] ], [ 6.3, S.cid[ 0 ] ], [ 6.4, S.cid[ 0 ] + 0.1 ], [ 6.4, S.cid[ 1 ] ], [ 0, S.cid[ 1 ] ]] ), C.cid, small ) );
		add( 'gasket', 'gasket', part( turned( [
			[ 6.0, S.gasket[ 0 ] ], [ 8.3, S.gasket[ 0 ] ], [ 8.88, 62.0 ], [ 8.88, 63.8 ], [ 8.7, S.gasket[ 1 ] ], [ 7.3, S.gasket[ 1 ] ], [ 7.3, S.cover[ 1 ] ],
			[ 8.5, S.cover[ 1 ] ], [ 8.5, S.vent[ 0 ] ], [ 6.5, S.vent[ 0 ] ], [ 6.5, S.cid[ 0 ] ], [ 6.0, S.cid[ 0 ] ]
		] ), C.gasket ) );

		// --- the winding: two separators, the cathode coated on both sides of its aluminium foil and the anode on both
		// sides of its copper foil, each a ribbon that follows the spiral from its first turn to its last
		const ribbon = ( n0, n1, [ f, l ], [ y0, y1 ], k ) => ( { n0, n1, from: f * TAU, to: l * TAU, y0, y1, k } );
		const O = OFFSET, Wt = W.turns, Ww = W.width, pose = this._pose = { laid: 0, radius: R_END, theta: THETA_END, spread: 0 };
		this.ribbons = {
			separator: new Ribbons( [ ribbon( O.separatorA, O.separatorA + T.separator, Wt.separatorA, Ww.separator, 0 ), ribbon( O.separatorB, O.separatorB + T.separator, Wt.separatorB, Ww.separator, 2 ) ], perTurn, pose ),
			cathode: new Ribbons( [ ribbon( O.cathodeIn, O.cathodeIn + T.cathode, Wt.cathode, Ww.cathode, 1 ), ribbon( O.cathodeOut, O.cathodeOut + T.cathode, Wt.cathode, Ww.cathode, 1 ) ], perTurn, pose ),
			aluminium: new Ribbons( [ ribbon( O.aluminium, O.aluminium + T.aluminium, Wt.cathode, Ww.cathode, 1 ) ], perTurn, pose ),
			anode: new Ribbons( [ ribbon( O.anodeIn, O.anodeIn + T.anode, Wt.anode, Ww.anode, 3 ), ribbon( O.anodeOut, O.anodeOut + T.anode, Wt.anode, Ww.anode, 3 ) ], perTurn, pose ),
			copper: new Ribbons( [ ribbon( O.copper, O.copper + T.copper, Wt.anode, Ww.anode, 3 ) ], perTurn, pose )
		};
		for ( const name of [ 'separator', 'cathode', 'aluminium', 'anode', 'copper' ] ) {

			const mesh = add( 'roll', name, part( this.ribbons[ name ].geometry, C[ name ], { threshold: 91 } ) );
			// the crease lines are measured once and would not follow the ribbon as it unrolls, and a ribbon has none to show
			for ( const child of mesh.children.slice() ) if ( child.isLineSegments2 ) mesh.remove( child );
			mesh.traverse( ( o ) => {

				o.frustumCulled = false;

			} );

		}

		// --- the hollow centre pin, a little off the axis as the scans show it
		const pin = W.pin, [ p0, p1 ] = pin.ends, ri = pin.radius - pin.wall;
		add( 'roll', 'pin', part( turned( [[ ri, p0 ], [ pin.radius - 0.1, p0 ], [ pin.radius, p0 + 0.1 ], [ pin.radius, p1 - 0.1 ], [ pin.radius - 0.1, p1 ], [ ri, p1 ]], 32 ).translate( pin.offset, 0, 0 ), C.pin, small ) );

		// --- the tabs: the cathode's from the middle of its length up through the upper insulator and folded under the
		// current-interrupt disc; the anode's from the outer end of the anode down past the lower insulator and across the
		// can's bottom to its middle, where it is welded
		const at = ( theta, n ) => {

			const a = THETA_END - Math.PI / 2 - theta;
			return { r: spiral( theta ) + n, u: [ Math.cos( a ), 0, Math.sin( a ) ], across: [ - Math.sin( a ), 0, Math.cos( a ) ] };

		};

		const ct = at( THETA_TAB, cathodeMid ), tabY = S.cid[ 0 ] - W.tab.thickness / 2 - 0.02;
		const point = ( o, r, y ) => [ o.u[ 0 ] * r, y, o.u[ 2 ] * r ];
		add( 'roll', 'cathodeTab', part( band( sculpt.filletPath( [ point( ct, ct.r, 44 ), point( ct, ct.r, tabY ), point( ct, 0.9, tabY ) ], 0.5, 0.25 ), ct.across, W.tab.width, W.tab.thickness ), C.cathodeTab, small ) );
		const tabStart = anodeTurns[ 1 ] - W.tab.width / 2 / spiral( anodeTurns[ 1 ] ) - 0.02, at2 = at( tabStart, O.anodeOut + T.anode + W.tab.thickness / 2 + 0.01 );
		const floor = NCR.bottom + W.tab.thickness / 2 + 0.01;
		add( 'roll', 'anodeTab', part( band( sculpt.filletPath( [ point( at2, at2.r, 14 ), point( at2, at2.r, floor ), point( at2, 0.4, floor ) ], 0.7, 0.25 ), at2.across, W.tab.width, W.tab.thickness ), C.anodeTab, small ) );

		// --- the two insulators, with a hole for the pin and, in the upper one, a slot for the cathode tab
		const slot = new Path(), sx = ct.u[ 0 ], sz = ct.u[ 2 ], hw = W.tab.width / 2 + 0.2, hr = 0.3;
		const corners = [[ ct.r - hr, - hw ], [ ct.r + hr, - hw ], [ ct.r + hr, hw ], [ ct.r - hr, hw ]].map( ( [ r, s ] ) => [ sx * r - sz * s, - ( sz * r + sx * s ) ] );
		slot.moveTo( ...corners[ 0 ] );
		for ( const c of corners.slice( 1 ).reverse() ) slot.lineTo( ...c );
		add( 'upperInsulator', 'upperInsulator', part( disc( 8.4, S.upperInsulator[ 0 ], S.upperInsulator[ 1 ], [ hole( 1.8 ), slot ] ), C.upperInsulator, small ) );
		add( 'lowerInsulator', 'lowerInsulator', part( disc( 8.4, S.lowerInsulator[ 0 ], S.lowerInsulator[ 1 ], [ hole( 1.8 ) ] ), C.lowerInsulator, small ) );

		/** The middle of the bare cell and the radius of the ball around it from there, for framing. */
		this.centre = new Vector3( 0, H / 2, 0 );
		this.extent = radius( root, this.centre );
		/** Where the cathode tab leaves the winding and where the anode tab runs down its outside, in model coordinates. */
		this.tabs = { cathode: new Vector3( ...point( ct, ct.r, S.winding[ 1 ] ) ), anode: new Vector3( ...point( at2, at2.r, 8 ) ) };
		this.exploded = 0;
		this.unrolled = 0;
		this.mode = 'none';
		/** The cut, made on the first call to `cut`; it adds large cap planes to `root`, so measure the model before that. */
		this.section = null;
		this._soc = NaN;
		this._steps = null;

	}

	/**
	 * Shows or hides groups of parts (sleeve, can, lowerInsulator, roll, upperInsulator, gasket, cid, vent, ptc, cover) or
	 * any mesh by its name in `meshes` (the keys of `PARTS`).
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {CellModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const target = this.groups[ key ] || this.meshes[ key ];
			if ( target ) target.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Takes the cell apart along its axis: the can with its sleeve slides down off the jelly roll and the lower insulator
	 * after it, and the upper insulator, the gasket, the current-interrupt disc, the vent disc, the PTC ring and the top
	 * cover rise off it in that order, by `APART`.
	 *
	 * @param {number} t - 0 assembled, 1 fully apart.
	 * @return {CellModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) this.groups[ key ].position.y = APART[ key ] * t;
		return this;

	}

	/**
	 * Unrolls the jelly roll into its flat ribbon. The roll rolls like a carpet towards +X along a floor at the bottom of the
	 * winding (z = −8.78), its outer end staying at x = 0, and the ribbon laid behind it lies flat in the plane z = −8.78,
	 * standing on its edge, 58 mm tall, with the separator that faces the bore on the side towards +Z. The tabs are hidden
	 * while it is unrolled. Moves every vertex of the winding in place and creates nothing.
	 *
	 * @param {number} t - 0 wound, 1 laid out flat.
	 * @param {number} [spread=0] - How far the four layers fan out once flat, so that each can be seen: every layer lies this
	 *     many millimetres further towards −Y than the one above it, and a little lower.
	 * @return {CellModel}
	 */
	unroll( t, spread = 0 ) {

		const P = this._pose;
		t = Math.min( 1, Math.max( 0, t ) );
		if ( t === this.unrolled && spread === P.spread ) return this;
		this.unrolled = t;
		P.laid = t * ROLL.length;
		P.radius = Math.sqrt( Math.max( RI * RI, R_END * R_END - 2 * B * P.laid ) );
		P.theta = ( P.radius - RI ) / B;
		P.spread = spread;
		for ( const name of Object.keys( this.ribbons ) ) this.ribbons[ name ].fill();
		this.meshes.cathodeTab.visible = this.meshes.anodeTab.visible = t === 0;
		return this;

	}

	/**
	 * How far the unrolling has got, as the reader would count it.
	 *
	 * @param {Object} [out]
	 * @return {{length: number, turns: number, area: number, radius: number, centre: number}} The length laid flat, mm, the
	 *     turns unwound, the area of separator laid flat, cm², the radius left on the roll, mm, and where the roll's middle
	 *     has got to along X, mm.
	 */
	progress( out = {} ) {

		out.length = this.unrolled * ROLL.length;
		out.turns = ( THETA_END - this._pose.theta ) / TAU;
		out.area = out.length * ROLL.width / 100;
		out.radius = this._pose.radius;
		out.centre = this._pose.laid;
		return out;

	}

	/**
	 * A point of the winding where it is now, for placing a label or a mark on it.
	 *
	 * @param {number} turns - Turns from the bore.
	 * @param {number} n - Distance out from the composite's inner face, mm (0 to 0.401).
	 * @param {number} y - Height, mm.
	 * @param {Vector3} [out]
	 * @param {number} [k=0] - Which layer, 0 to 3, as they fan out once flat: the separator facing the bore, the cathode,
	 *     the other separator, the anode.
	 * @return {Vector3} In model coordinates.
	 */
	windingPoint( turns, n, y, out = new Vector3(), k = 0 ) {

		place( turns * TAU, n, k, this._pose, _a );
		return out.set( _a.x, y - _a.shift, _a.z );

	}

	/**
	 * Opens the cell with a section.
	 *
	 * @param {boolean|'none'|'along'|'across'} [mode='along'] - 'along' is the plane through the axis square to Z, keeping
	 *     the half towards −Z; 'across' a plane square to the axis, keeping what lies below it; true means 'along'.
	 * @param {number} [at] - For 'across', the height, mm; the middle of the winding by default.
	 * @return {CellModel}
	 */
	cut( mode = 'along', at = ( STATIONS.winding[ 0 ] + STATIONS.winding[ 1 ] ) / 2 ) {

		if ( mode === true ) mode = 'along';
		if ( mode === false ) mode = 'none';
		this.mode = mode;
		if ( this.section === null ) {

			if ( mode === 'none' ) return this;
			this.section = new Section( this.root );
			for ( const [ name, angle, spacing, outline ] of HATCH ) this.section.add( this.meshes[ name ], { angle, spacing, outline, contrast: outline ? 0.16 : 0.03 } );

		}

		this.section.enabled = mode !== 'none';
		if ( mode === 'along' ) this.section.local.set( _n.set( 0, 0, - 1 ), 0 );
		else if ( mode === 'across' ) this.section.local.set( _n.set( 0, - 1, 0 ), at );
		return this;

	}

	/**
	 * Tints the electrodes by the state of charge: the electrode that holds the lithium shows its full colour and the other
	 * a pale one, so that the anode deepens as the cell fills and the cathode as it empties. Creates nothing after the first call.
	 *
	 * @param {number} soc - 0 to 1.
	 * @param {Object} [o]
	 * @param {string} [o.anode] - Colour of the full anode; the anode's own colour by default.
	 * @param {string} [o.cathode] - Colour of the full cathode.
	 * @param {string} [o.empty='#F1EEE7'] - What an empty electrode fades towards.
	 * @param {number} [o.fade=0.7] - How far it fades.
	 * @return {CellModel}
	 */
	state( soc, { anode = this.colors.anode, cathode = this.colors.cathode, empty = '#F1EEE7', fade = 0.7 } = {} ) {

		const key = anode + cathode + empty + fade;
		if ( this._steps === null || this._steps.key !== key ) {

			// sixteen steps of each, made once
			this._steps = { key, anode: [], cathode: [] };
			for ( let i = 0; i < 16; i ++ ) {

				this._steps.anode.push( mix( empty, anode, 1 - fade + fade * i / 15 ) );
				this._steps.cathode.push( mix( empty, cathode, 1 - fade + fade * ( 15 - i ) / 15 ) );

			}

		}

		const i = Math.round( 15 * Math.min( 1, Math.max( 0, soc ) ) );
		this.soc = soc;
		recolor( this.meshes.anode, this._steps.anode[ i ] );
		recolor( this.meshes.cathode, this._steps.cathode[ i ] );
		return this;

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		if ( this.section ) this.section.update();
		return this;

	}

}

/** Radius of the ball around everything under `object` from `centre`, in the object's own coordinates. */
function radius( object, centre ) {

	let r = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) r = Math.max( r, _p.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld ).distanceTo( centre ) );

	} );
	return r;

}

