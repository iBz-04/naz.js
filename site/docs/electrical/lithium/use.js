// Using the cell and charging it: the NCR18650B as a rested voltage behind a resistance and one slower resistance and
// capacitance, run on a circuit simulation while it discharges into a load, warms itself and is charged at constant
// current and then constant voltage, each drawn over the maker's own curves.
import { Figure, arrow, circle, circuit as draw2d, faded, labelSize, line, mix, palette, reading, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';

const { charge, resistor, capacitor } = draw2d;
const TAU = Math.PI * 2;

// --- the maker's curves ----------------------------------------------------------------------

/** Capacity discharged, mAh, at which the four rate curves were read. */
const RATE_MAH = [ 0, 100, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3100, 3200, 3250 ];

/**
 * The maker's discharge at four rates and 25 °C, volts at the capacities above, each ending at 2.50 V at the capacity
 * given; read from the vector paths of the maker's chart to about 0.005 V and 10 mAh. The 0.5 C curve stops before 3250.
 */
const RATES = [
	{ c: 0.2, end: 3310, wh: 11.9, volts: [ 4.13, 4.069, 4.025, 3.937, 3.854, 3.785, 3.715, 3.644, 3.584, 3.534, 3.488, 3.430, 3.350, 3.213, 3.121, 2.949, 2.804 ] },
	{ c: 0.5, end: 3250, wh: 11.4, volts: [ 4.02, 3.987, 3.945, 3.857, 3.774, 3.705, 3.632, 3.555, 3.494, 3.436, 3.379, 3.315, 3.224, 3.043, 2.905, 2.663 ] },
	{ c: 1, end: 3280, wh: 11.1, volts: [ 3.92, 3.872, 3.831, 3.752, 3.671, 3.597, 3.519, 3.442, 3.377, 3.320, 3.262, 3.194, 3.100, 2.950, 2.849, 2.697, 2.592 ] },
	{ c: 2, end: 3290, wh: 10.5, volts: [ 3.69, 3.632, 3.607, 3.545, 3.469, 3.395, 3.315, 3.235, 3.163, 3.100, 3.036, 2.965, 2.882, 2.783, 2.726, 2.644, 2.580 ] }
];

/** Capacity discharged, mAh, at which the five temperature curves were read. */
const TEMP_MAH = [ 0, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 2750, 3000 ];

/** The maker's discharge at 1 C (3.25 A) at five temperatures, charged at 25 °C, to 2.50 V; read like the rate curves. */
const TEMPS = [
	{ t: 40, end: 3350, volts: [ 4.08, 3.918, 3.870, 3.781, 3.698, 3.624, 3.474, 3.353, 3.244, 3.168, 3.069 ] },
	{ t: 25, end: 3280, volts: [ 4.07, 3.872, 3.830, 3.751, 3.670, 3.596, 3.442, 3.320, 3.193, 3.100, 2.950 ] },
	{ t: 0, end: 3010, volts: [ 3.89, 3.587, 3.624, 3.607, 3.547, 3.475, 3.308, 3.153, 2.968, 2.810 ] },
	{ t: - 10, end: 2880, volts: [ 3.32, 3.370, 3.482, 3.507, 3.459, 3.385, 3.207, 3.030, 2.808, 2.634 ] },
	{ t: - 20, end: 2590, volts: [ 2.61, 2.929, 3.276, 3.354, 3.313, 3.232, 3.045, 2.841, 2.549 ] }
];

/**
 * The maker's charge at constant current, 1.625 A, then 4.20 V, to 65 mA, at 25 °C: volts, milliamperes and mAh put in at
 * each time in minutes. At 0 and 45 °C the maker's chart was read only at a few times: the voltage at 5, 20 and 60 minutes,
 * the moment the voltage reaches 4.20 V and the capacity then, the current at 120 minutes and the capacity at the end.
 */
const CHARGE_MIN = [ 0.5, 2, 5, 10, 20, 30, 45, 60, 75, 90, 100, 105, 110, 115, 120, 150, 170, 180 ];
const CHARGE_25 = {
	volts: [ 3.31, 3.45, 3.53, 3.55, 3.62, 3.68, 3.75, 3.84, 3.95, 4.07, 4.14, 4.18, 4.20, 4.20, 4.20, 4.20, 4.20, 4.20 ],
	ma: [ 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1625, 1266, 865, 624, 190, 107, 75 ],
	mah: [ 14, 54, 134, 273, 541, 813, 1219, 1625, 2030, 2438, 2709, 2843, 2968, 3056, 3120, 3317, 3361, 3375 ]
};
const CHARGES = [
	{ t: 0, at: [ 5, 20, 60 ], volts: [ 3.76, 3.80, 3.97 ], cv: 93.6, cvMah: 2535, ma120: 378, end: 3050, endMin: 170 },
	{ t: 25, at: [ 5, 20, 60 ], volts: [ 3.53, 3.62, 3.84 ], cv: 106.5, cvMah: 2885, ma120: 624, end: 3379, endMin: 184 },
	{ t: 45, at: [ 5, 20, 60 ], volts: [ 3.48, 3.60, 3.82 ], cv: 106, cvMah: 2870, ma120: 688, end: 3270, endMin: 154 }
];

// --- the cell as a circuit ---------------------------------------------------------------------

/** One C for this cell: its minimum capacity of 3.25 A h delivered in an hour, the rate the maker's curves are named by, A. */
export const C_RATE = 3.25;

/** Capacity counted from full to empty at 0.2 C, the maker's 0.2 C curve, A h. */
export const CAPACITY = 3.31;

/**
 * The rested voltage against state of charge, a flat list of state of charge and volts in rising order. It is the maker's
 * 0.2 C curve with the 0.045 V that 0.65 A loses across about 0.07 Ω added back, the state of charge being 1 less the
 * charge drawn over 3310 mAh; derived, to about 0.03 V, since no rested curve is published. A full cell is put at the
 * charge voltage, 4.20 V, so that a charger held there stops pushing current once the cell is full.
 */
export const REST = ( () => {

	const mah = RATE_MAH.concat( [ 3310 ] ), volts = RATES[ 0 ].volts.concat( [ 2.50 ] ), out = [];
	for ( let i = mah.length - 1; i >= 0; i -- ) out.push( 1 - mah[ i ] / 3310, i === 0 ? 4.20 : volts[ i ] + 0.045 );
	return out;

} )();

/**
 * Numbers of the electrical and thermal model. R0 and the capacitance are assumed; the resistance of the slower branch,
 * how it rises as the cell empties and how it grows in the cold, and the cooling of the can were tuned so that the model
 * follows the maker's four rate curves and five temperature curves together; the heat capacity is the sheet's 47.5 g at an
 * assumed 950 J/(kg K), and the winding's conduction across its turns is assumed.
 */
export const CELL = {
	r0: 0.035, // Ω, the fast part, assumed (inside the 14.7 to 36.7 mΩ published for cells of this build)
	r1: 0.045, // Ω, the slower part at 25 °C when full, tuned
	empty: 1.54, // R1 grows by 1 + empty × ( 1 − state of charge )², tuned
	activation: 3550, // K, R1 grows as exp( activation ( 1 / T − 1 / 298.15 ) ), tuned
	c1: 222, // F, so that R1 C1 is 10 s at 25 °C, assumed
	mass: 0.0475, heat: 950, // kg, exact; J/(kg K), assumed
	area: 0.0042, // m², the can's surface, derived
	cooling: 35, // W/(m² K), tuned so that 2 C warms the cell about 24 K in half an hour
	conduction: 0.5, // W/(m K) across the turns of the winding, assumed
	radius: 9.1e-3, height: 64.93e-3, inner: 1.65e-3, outer: 8.8e-3, // m: the can, and the winding's bore and outside, exact and measured
	full: 4.20, cutoff: 2.50, taper: 0.065 // V, V, A, exact
};

const SHELLS = 16;

/**
 * The NCR18650B run on a `Circuit`: a battery element holding the rested voltage, R0 in series, and R1 with C1 across it,
 * between the cell's terminals, with a current source for a load or a charger's constant current and a 4.20 V source
 * behind a switch for the charger's constant voltage. The resistances follow the temperature of a small model of heat
 * across the cell: rings from the axis to the can, heated by the power the two resistances take in, spread across the
 * winding by conduction and lost from the can to the air, stepped implicitly so that a long step stays steady.
 */
export class CellCircuit {

	constructor() {

		const c = this.circuit = new Circuit( { nodes: 8, elements: 8 } );
		const a = c.node(), b = c.node();
		this.plus = c.node();
		const s = c.node();
		this.cell = c.battery( a, 0, { voltage: REST, resistance: 0, capacity: CAPACITY, charge: 1 } );
		this.r0 = c.resistor( a, b, CELL.r0 );
		this.r1 = c.resistor( b, this.plus, CELL.r1 );
		this.c1 = c.capacitor( b, this.plus, CELL.c1 );
		this.load = c.currentSource( this.plus, 0, 0 );
		this.source = c.voltageSource( s, 0, CELL.full );
		this.gate = c.switch( s, this.plus, false, { on: 1e-5 } );
		// the rings of the heat model, of equal width from the axis to the outside of the can
		this.temperature = new Float64Array( SHELLS );
		this._volume = new Float64Array( SHELLS );
		this._share = new Float64Array( SHELLS );
		this._lo = new Float64Array( SHELLS );
		this._mid = new Float64Array( SHELLS );
		this._hi = new Float64Array( SHELLS );
		this._rhs = new Float64Array( SHELLS );
		const dr = CELL.radius / SHELLS;
		let wound = 0;
		for ( let i = 0; i < SHELLS; i ++ ) {

			const r0 = i * dr, r1 = r0 + dr, mid = r0 + dr / 2;
			this._volume[ i ] = Math.PI * ( r1 * r1 - r0 * r0 ) * CELL.height;
			if ( mid > CELL.inner && mid < CELL.outer ) {

				this._share[ i ] = this._volume[ i ];
				wound += this._volume[ i ];

			}

		}

		for ( let i = 0; i < SHELLS; i ++ ) this._share[ i ] /= wound; // heat is made only in the winding
		this._capacity = CELL.mass * CELL.heat / ( Math.PI * CELL.radius * CELL.radius * CELL.height ); // J/(m³ K)
		this.reset( 1, 25 );

	}

	/**
	 * Starts again from rest.
	 *
	 * @param {number} soc - State of charge, 0 to 1.
	 * @param {number} celsius - Temperature of the whole cell and of the air round it.
	 */
	reset( soc, celsius ) {

		const c = this.circuit;
		c.reset();
		c.soc[ this.cell ] = soc;
		c.setValue( this.load, 0 );
		c.setSwitch( this.gate, false );
		this.temperature.fill( celsius );
		this.ambient = celsius;
		this.time = 0; // s
		this.drawn = 0; // A h taken out; negative while charging
		this.energy = 0; // W h delivered
		this.heat = 0; // W
		this.resistance = CELL.r0 + CELL.r1;
		this._settle();

	}

	/** Solves the circuit once with a tiny step, so that its readings are right before time has passed. */
	_settle() {

		this._resist();
		this.circuit.step( 1e-6 );

	}

	/** Draws a steady current from the cell, A; zero for none. */
	draw( amps ) {

		this.circuit.setSwitch( this.gate, false );
		this.circuit.setValue( this.load, amps );

	}

	/** Pushes a constant current into the cell, A. */
	push( amps ) {

		this.circuit.setSwitch( this.gate, false );
		this.circuit.setValue( this.load, - amps );

	}

	/** Holds the cell's terminals at the charge voltage. */
	hold() {

		this.circuit.setValue( this.load, 0 );
		this.circuit.setSwitch( this.gate, true );

	}

	/** Stops all current. */
	stop() {

		this.circuit.setValue( this.load, 0 );
		this.circuit.setSwitch( this.gate, false );

	}

	/** Sets the two resistances for the cell's mean temperature and state of charge. */
	_resist() {

		const kelvin = this.mean + 273.15, empty = 1 - this.soc;
		const r1 = CELL.r1 * ( 1 + CELL.empty * empty * empty ) * Math.exp( CELL.activation * ( 1 / kelvin - 1 / 298.15 ) );
		this.circuit.setValue( this.r1, r1 );
		this.resistance = CELL.r0 + r1;

	}

	/**
	 * Advances the cell by one step.
	 *
	 * @param {number} h - s.
	 */
	step( h ) {

		const c = this.circuit;
		this._resist();
		c.step( h );
		this.heat = c.power[ this.r0 ] + c.power[ this.r1 ];
		// heat across the cell: rings joined by conduction, the outer one losing heat to the air, solved implicitly
		const T = this.temperature, lo = this._lo, mid = this._mid, hi = this._hi, rhs = this._rhs, dr = CELL.radius / SHELLS, k = CELL.conduction;
		for ( let i = 0; i < SHELLS; i ++ ) {

			const store = this._capacity * this._volume[ i ] / h;
			const inward = i > 0 ? k * TAU * i * dr * CELL.height / dr : 0, outward = i < SHELLS - 1 ? k * TAU * ( i + 1 ) * dr * CELL.height / dr : 0;
			lo[ i ] = - inward;
			hi[ i ] = - outward;
			mid[ i ] = store + inward + outward;
			rhs[ i ] = store * T[ i ] + this.heat * this._share[ i ];

		}

		mid[ SHELLS - 1 ] += CELL.cooling * CELL.area;
		rhs[ SHELLS - 1 ] += CELL.cooling * CELL.area * this.ambient;
		for ( let i = 1; i < SHELLS; i ++ ) {

			const m = lo[ i ] / mid[ i - 1 ];
			mid[ i ] -= m * hi[ i - 1 ];
			rhs[ i ] -= m * rhs[ i - 1 ];

		}

		T[ SHELLS - 1 ] = rhs[ SHELLS - 1 ] / mid[ SHELLS - 1 ];
		for ( let i = SHELLS - 2; i >= 0; i -- ) T[ i ] = ( rhs[ i ] - hi[ i ] * T[ i + 1 ] ) / mid[ i ];
		const amps = this.amps;
		this.drawn += amps * h / 3600;
		this.energy += amps * this.volts * h / 3600;
		this.time += h;

	}

	/** Volts at the terminals. */
	get volts() {

		return this.circuit.voltage[ this.plus ];

	}

	/** Current delivered, A; negative while charging. */
	get amps() {

		return - this.circuit.current[ this.cell ];

	}

	/** The rested voltage for the present state of charge, V. */
	get rest() {

		return this.circuit.openVoltage( this.cell );

	}

	/** State of charge, 0 to 1. */
	get soc() {

		return this.circuit.soc[ this.cell ];

	}

	/** Current the charger's constant voltage pushes in, A. */
	get held() {

		return this.circuit.current[ this.gate ];

	}

	/** Whether the charger is holding the voltage. */
	get holding() {

		return this.circuit.closed( this.gate );

	}

	/** The cell's temperature averaged over its volume, °C. */
	get mean() {

		let sum = 0, volume = 0;
		for ( let i = 0; i < SHELLS; i ++ ) {

			sum += this.temperature[ i ] * this._volume[ i ];
			volume += this._volume[ i ];

		}

		return sum / volume;

	}

	/** Temperature on the axis, °C. */
	get core() {

		return this.temperature[ 0 ];

	}

	/** Temperature of the can, °C. */
	get surface() {

		return this.temperature[ SHELLS - 1 ];

	}

	/**
	 * Temperature at a radius, joining the rings' middles with straight lines, °C.
	 *
	 * @param {number} r - m.
	 * @return {number}
	 */
	at( r ) {

		const x = r / ( CELL.radius / SHELLS ) - 0.5, i = Math.max( 0, Math.min( SHELLS - 2, Math.floor( x ) ) ), t = Math.max( 0, Math.min( 1, x - i ) );
		return this.temperature[ i ] + ( this.temperature[ i + 1 ] - this.temperature[ i ] ) * t;

	}

}

// --- drawing helpers ------------------------------------------------------------------------------

const DASH = [ 5, 5 ], DOTS = [ 2, 4 ];

/**
 * The frame of a plot: grid lines, numbers along the bottom and the left, and the names of its axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Array<number>} xs - Values along the bottom that get a number.
 * @param {Array<number>} ys - Values up the side.
 * @param {Array<number>} range - [ x0, x1, y0, y1 ].
 * @param {Array<string>} xText
 * @param {Array<string>} yText
 * @param {string} xName
 * @param {string} yName
 */
function axes( ctx, box, xs, ys, range, xText, yText, xName, yName ) {

	const P = palette(), size = labelSize( 13 ), grid = faded( P.ink, 0.08 ), ink = faded( P.ink, 0.45 );
	for ( let i = 0; i < xs.length; i ++ ) {

		const x = px( box, range, xs[ i ] );
		line( ctx, x, box.y, x, box.y + box.h, grid, 1 );
		write( ctx, xText[ i ], x, box.y + box.h + size * 0.9, P.muted, size );

	}

	for ( let i = 0; i < ys.length; i ++ ) {

		const y = py( box, range, ys[ i ] );
		line( ctx, box.x, y, box.x + box.w, y, grid, 1 );
		write( ctx, yText[ i ], box.x - 5, y, P.muted, size, 'right' );

	}

	line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, ink, 1.2 );
	line( ctx, box.x, box.y, box.x, box.y + box.h, ink, 1.2 );
	write( ctx, xName, box.x + box.w, box.y + box.h + size * 2.2, P.text, size, 'right' );
	write( ctx, yName, box.x, box.y - size * 1.1, P.text, size, 'left' );

}

/** Where a value falls across a plot, px. */
const px = ( box, range, x ) => box.x + box.w * ( x - range[ 0 ] ) / ( range[ 1 ] - range[ 0 ] );

/** Where a value falls up a plot, px. */
const py = ( box, range, y ) => box.y + box.h * ( 1 - ( y - range[ 2 ] ) / ( range[ 3 ] - range[ 2 ] ) );

/**
 * A curve through a plot, clipped to its box.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Array<number>} range
 * @param {ArrayLike<number>} xs
 * @param {ArrayLike<number>} ys
 * @param {number} n - Points to draw.
 * @param {string} color
 * @param {number} width
 * @param {Array<number>} [dash]
 */
function curve( ctx, box, range, xs, ys, n, color, width, dash = null ) {

	if ( n < 2 ) return;
	ctx.save();
	ctx.beginPath();
	ctx.rect( box.x, box.y - 3, box.w, box.h + 6 );
	ctx.clip();
	ctx.beginPath();
	for ( let i = 0; i < n; i ++ ) {

		const x = px( box, range, xs[ i ] ), y = py( box, range, ys[ i ] );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	if ( dash ) ctx.setLineDash( dash );
	ctx.stroke();
	ctx.restore();

}

/**
 * The cell's symbol, a long plate for its positive side above a short one for its negative, on a vertical wire.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} size - Half the width of the long plate, px.
 * @param {string} color
 */
function cellSymbol( ctx, x, y, size, color ) {

	const g = size * 0.32;
	line( ctx, x - size, y - g, x + size, y - g, color, 3 );
	line( ctx, x - size * 0.5, y + g, x + size * 0.5, y + g, color, 5 );

}

/**
 * The places of a circuit drawn as a loop: the cell's parts down the left side and a load or charger on the right.
 *
 * @typedef {Object} Loop
 * @property {number} left
 * @property {number} right
 * @property {number} top
 * @property {number} bottom
 */

/**
 * The cell drawn as the circuit it is modelled by, in a dashed outline: from the negative terminal at the bottom, the rested
 * voltage, R0, and R1 with C1 across it, up to the positive terminal, each named with its value now.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Loop} g
 * @param {CellCircuit} cell
 * @param {Object} texts - The readings that write the values.
 * @param {number} fs - Text size, px.
 */
function cellParts( ctx, g, cell, texts, fs ) {

	const P = palette(), x = g.left, h = g.bottom - g.top, rc = h * 0.075;
	ctx.setLineDash( DASH );
	ctx.strokeStyle = faded( P.ink, 0.4 );
	ctx.lineWidth = 1.2;
	ctx.beginPath();
	ctx.roundRect( x - h * 0.17, g.top + h * 0.06, g.box - x + h * 0.17, h * 0.88, 10 );
	ctx.stroke();
	ctx.setLineDash( [] );
	write( ctx, 'inside the cell', g.box - 6, g.top + h * 0.94 - fs * 0.7, P.muted, labelSize( 12 ), 'right' );
	// wires between the parts
	line( ctx, x, g.bottom, x, g.bottom - h * 0.22, P.ink, 2.5 );
	line( ctx, x, g.bottom - h * 0.3, x, g.bottom - h * 0.38, P.ink, 2.5 );
	line( ctx, x, g.bottom - h * 0.56, x, g.bottom - h * 0.64, P.ink, 2.5 );
	line( ctx, x - rc, g.bottom - h * 0.64, x + rc, g.bottom - h * 0.64, P.ink, 2.5 );
	line( ctx, x - rc, g.bottom - h * 0.86, x + rc, g.bottom - h * 0.86, P.ink, 2.5 );
	line( ctx, x, g.bottom - h * 0.86, x, g.top, P.ink, 2.5 );
	cellSymbol( ctx, x, g.bottom - h * 0.26, h * 0.075, P.c5 );
	resistor( ctx, x, g.bottom - h * 0.38, x, g.bottom - h * 0.56, h * 0.028, P.c3 );
	resistor( ctx, x - rc, g.bottom - h * 0.64, x - rc, g.bottom - h * 0.86, h * 0.024, P.c4 );
	capacitor( ctx, x + rc, g.bottom - h * 0.64, g.bottom - h * 0.86, h * 0.04, P.c4 );
	const tx = x + h * 0.15;
	write( ctx, texts.rest( cell.rest ), tx - h * 0.05, g.bottom - h * 0.26, P.c5, fs, 'left' );
	write( ctx, texts.r0( CELL.r0 * 1000 ), tx - h * 0.05, g.bottom - h * 0.47, P.c3, fs, 'left' );
	write( ctx, texts.r1( ( cell.resistance - CELL.r0 ) * 1000 ), tx, g.bottom - h * 0.79, P.c4, fs, 'left' );
	write( ctx, texts.c1( CELL.c1 ), tx, g.bottom - h * 0.79 + fs * 1.15, P.c4, fs, 'left' );

}

/** The readings the cell's parts are named with, made once for each figure. */
function partTexts() {

	return { rest: reading( 'rests at {0} V', 2 ), r0: reading( 'R₀ {0} mΩ', 0 ), r1: reading( 'R₁ {0} mΩ', 0 ), c1: reading( 'C₁ {0} F', 0 ) };

}

/**
 * The loop's wires and terminals, with electrons running round it: out of the negative terminal while the cell delivers, and
 * into it while it is charged.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Loop} g
 * @param {Float32Array} points - Room for eight numbers.
 * @param {number} phase - How far the electrons have gone, px.
 * @param {number} amps - Current delivered.
 * @param {number} fs
 */
function loopWires( ctx, g, points, phase, amps, fs ) {

	const P = palette();
	line( ctx, g.left, g.top, g.right, g.top, P.ink, 2.5 );
	line( ctx, g.left, g.bottom, g.right, g.bottom, P.ink, 2.5 );
	line( ctx, g.right, g.top, g.right, g.mid - g.gap, P.ink, 2.5 );
	line( ctx, g.right, g.mid + g.gap, g.right, g.bottom, P.ink, 2.5 );
	const forward = amps >= 0;
	points[ 0 ] = forward ? g.left : g.left;
	points[ 1 ] = forward ? g.bottom : g.top;
	points[ 2 ] = g.right;
	points[ 3 ] = forward ? g.bottom : g.top;
	points[ 4 ] = g.right;
	points[ 5 ] = forward ? g.top : g.bottom;
	points[ 6 ] = g.left;
	points[ 7 ] = forward ? g.top : g.bottom;
	DOTS_STYLE.alpha = smoothstep( 0.005, 0.05, Math.abs( amps ) );
	charge( ctx, points, phase, P.c0, DOTS_STYLE );
	circle( ctx, g.left, g.top, 4, P.paper, P.ink, 1.8 );
	circle( ctx, g.left, g.bottom, 4, P.paper, P.ink, 1.8 );
	write( ctx, '+', g.left - fs * 0.8, g.top - fs * 0.1, P.text, fs );
	write( ctx, '−', g.left - fs * 0.8, g.bottom - fs * 0.1, P.text, fs );

}

/**
 * A load that draws a steady current: a circle with an arrow down through it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 */
function sink( ctx, x, y, r, color ) {

	circle( ctx, x, y, r, palette().paper, color, 2.5 );
	arrow( ctx, x, y - r * 0.6, x, y + r * 0.62, color, ARROW_SMALL );

}

const DOTS_STYLE = { gap: 22, radius: 3, alpha: 1 };
const ARROW_SMALL = { width: 2.2, headWidth: 8, headLength: 7 };
const ARROW_HEAT = { width: 2.4, headWidth: 9, headLength: 8 };

// --- figures --------------------------------------------------------------------------------------

const MAH_TICKS = [ 0, 1000, 2000, 3000 ], MAH_TEXT = [ '0', '1000', '2000', '3000' ];
const VOLT_TICKS = [ 2.5, 3, 3.5, 4 ], VOLT_TEXT = [ '2.5', '3.0', '3.5', '4.0' ];
const DISCHARGE_RANGE = [ 0, 3500, 2.4, 4.3 ];
const TRACE = 720;

/**
 * Runs the cell on a fixed step so that a whole discharge or charge takes about the same time on screen.
 *
 * @param {CellCircuit} cell
 * @param {number} seconds - Of the cell's time, to cover in this step.
 * @param {function():boolean} after - Called after each small step; returns true to stop.
 */
function advance( cell, seconds, after ) {

	const n = Math.max( 1, Math.ceil( seconds / 2 ) ), h = seconds / n;
	for ( let i = 0; i < n; i ++ ) {

		cell.step( h );
		if ( after() ) return;

	}

}

export const figures = [
	{
		id: 'use-discharge',
		title: 'Discharging into a load',
		text: 'Drawn as a <span class="naz-c5">rested voltage</span> that falls as lithium leaves the graphite, behind a <span class="naz-c3">resistance</span> that acts at once and a <span class="naz-c4">second resistance with a capacitor across it</span> that takes some seconds to build up, the cell loses more of its voltage inside the harder a load pulls on it, so the <span class="naz-c2">voltage at its terminals</span> traced live here falls onto the maker’s own curves at each of the four rates and gives up about a tenth of the energy as heat at 2 C, while the split between the two resistances, the capacitor and the way they change are assumed or tuned to fit and the rested voltage is worked out from the slowest curve.',
		controls: [ 'slider' ],
		build( container, rateEl ) {

			const P = palette(), cell = new CellCircuit(), texts = partTexts(), points = new Float32Array( 8 );
			const xs = new Float32Array( TRACE ), ys = new Float32Array( TRACE ), restXs = new Float32Array( 64 ), restYs = new Float32Array( 64 ), makerXs = new Float32Array( RATE_MAH.length + 1 ), makerYs = new Float32Array( RATE_MAH.length + 1 );
			const box = { x: 0, y: 0, w: 0, h: 0 }, g = { left: 0, right: 0, top: 0, bottom: 0, mid: 0, gap: 0, box: 0 };
			const ampText = reading( '{0} A, {1} C', 2, 2 ), voltText = reading( '{0} V at the terminals', 3 ), lostText = reading( '{0} V lost inside', 3 ), energyText = reading( '{0} W h delivered', 2 ), tempText = reading( 'cell at {0} °C', 1 );
			const resultText = reading( 'model {0} W h, maker {1} W h', 2, 1 ), endText = reading( 'empty at {0} mAh, maker {1} mAh', 0, 0 ), loadText = reading( '{0} A', 2 );
			let count = 0, pause = 0, phase = 0, wide = true, done = false, next = 0;

			// the rested voltage drawn against charge taken, from full to empty
			for ( let i = 0; i < 64; i ++ ) {

				const soc = 1 - i / 63;
				restXs[ i ] = ( 1 - soc ) * CAPACITY * 1000;
				restYs[ i ] = cell.circuit.openVoltage( cell.cell, soc );

			}

			/** The maker's curve nearest the rate chosen, or -1 when the rate lies between the printed ones. */
			const printed = ( c ) => {

				for ( let i = 0; i < RATES.length; i ++ ) if ( Math.abs( RATES[ i ].c - c ) < 0.026 ) return i;
				return - 1;

			};

			function restart( f ) {

				cell.reset( 1, 25 );
				cell.draw( f.params.rate * C_RATE );
				cell.step( 1e-3 );
				count = 0;
				pause = 0;
				done = false;
				next = 0;
				record();

			}

			function record() {

				if ( count >= TRACE ) return;
				xs[ count ] = cell.drawn * 1000;
				ys[ count ] = cell.volts;
				count ++;

			}

			/** Checks the cell after each small step, records it and says when to stop. */
			const onStep = () => {

				if ( cell.volts <= CELL.cutoff || cell.soc <= 0 ) {

					record();
					cell.stop();
					done = true;
					return true;

				}

				if ( cell.drawn * 1000 >= next ) {

					record();
					next = cell.drawn * 1000 + 6;

				}

				return false;

			};

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.66 : 1.75,
				animated: true,
				fixedStep: 1 / 60,
				label: 'A lithium-ion cell drawn as its equivalent circuit driving a steady load, with its terminal voltage traced against the charge drawn over the maker’s four discharge curves',
				params: { rate: 1 },
				setup: restart,
				onParam: restart,
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					if ( done ) {

						pause += h;
						if ( pause > 2.5 ) restart( f );
						return;

					}

					// a whole discharge takes about fourteen seconds on screen, whatever the rate
					const hours = CAPACITY / ( f.params.rate * C_RATE );
					advance( cell, hours * 3600 / 14 * h, onStep );
					phase += h * 40 * Math.sqrt( Math.abs( cell.amps ) );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 14 : 13 ), amps = cell.amps;
					// the circuit on the left, or on top on a phone
					g.top = wide ? H * 0.1 : H * 0.05;
					g.bottom = wide ? H * 0.62 : H * 0.36;
					g.left = wide ? W * 0.075 : W * 0.13;
					g.box = wide ? W * 0.27 : W * 0.58;
					g.right = wide ? W * 0.35 : W * 0.78;
					g.mid = ( g.top + g.bottom ) / 2;
					g.gap = ( g.bottom - g.top ) * 0.1;
					loopWires( ctx, g, points, phase, done ? 0 : amps, fs );
					cellParts( ctx, g, cell, texts, fs );
					sink( ctx, g.right, g.mid, g.gap, P.ink );
					write( ctx, 'load', g.right + g.gap * 1.4, g.mid - fs * 0.6, P.text, fs, 'left' );
					write( ctx, loadText( done ? 0 : amps ), g.right + g.gap * 1.4, g.mid + fs * 0.6, P.text, fs, 'left' );

					// the readings
					const rx = wide ? W * 0.1 : W * 0.06;
					let ry = wide ? H * 0.71 : H * 0.42;
					const step = fs * 1.35;
					write( ctx, ampText( f.params.rate * C_RATE, f.params.rate ), rx, ry, P.text, fs, 'left' );
					write( ctx, voltText( cell.volts ), rx, ry += step, P.c2, fs, 'left' );
					write( ctx, lostText( done ? 0 : cell.rest - cell.volts ), rx, ry += step, P.c3, fs, 'left' );
					write( ctx, energyText( cell.energy ), rx, ry += step, P.text, fs, 'left' );
					if ( wide ) write( ctx, tempText( cell.mean ), rx, ry += step, P.c1, fs, 'left' );
					else write( ctx, tempText( cell.mean ), W * 0.94, H * 0.42, P.c1, fs, 'right' );
					const k = printed( f.params.rate );

					// the plot: the maker's curves, the rested voltage and the model's trace
					box.x = wide ? W * 0.5 : W * 0.15;
					box.y = wide ? H * 0.1 : H * 0.62;
					box.w = wide ? W * 0.46 : W * 0.8;
					box.h = wide ? H * 0.72 : H * 0.29;
					axes( ctx, box, MAH_TICKS, VOLT_TICKS, DISCHARGE_RANGE, MAH_TEXT, VOLT_TEXT, 'charge drawn, mAh', 'volts' );
					curve( ctx, box, DISCHARGE_RANGE, restXs, restYs, 64, faded( P.c5, 0.7 ), 1.4, DASH );
					for ( let i = 0; i < RATES.length; i ++ ) {

						const r = RATES[ i ], n = r.volts.length;
						for ( let j = 0; j < n; j ++ ) {

							makerXs[ j ] = RATE_MAH[ j ];
							makerYs[ j ] = r.volts[ j ];

						}

						makerXs[ n ] = r.end;
						makerYs[ n ] = CELL.cutoff;
						const near = i === k;
						curve( ctx, box, DISCHARGE_RANGE, makerXs, makerYs, n + 1, near ? faded( P.ink, 0.55 ) : faded( P.ink, 0.2 ), near ? 2 : 1.3, DOTS );

					}

					if ( k >= 0 ) write( ctx, RATE_NAMES[ k ], px( box, DISCHARGE_RANGE, 2000 ) + 4, py( box, DISCHARGE_RANGE, RATES[ k ].volts[ 9 ] ) - fs * 0.75, P.text, labelSize( 12 ), 'left' );
					curve( ctx, box, DISCHARGE_RANGE, xs, ys, count, P.c2, 2.6 );
					const cx = px( box, DISCHARGE_RANGE, cell.drawn * 1000 ), cy = py( box, DISCHARGE_RANGE, cell.volts );
					if ( ! done ) line( ctx, cx, cy, cx, py( box, DISCHARGE_RANGE, cell.rest ), P.c3, 3 );
					circle( ctx, cx, cy, 5, P.c2, P.paper, 2 );
					write( ctx, 'rested', px( box, DISCHARGE_RANGE, 3000 ), py( box, DISCHARGE_RANGE, 3.45 ) - fs * 0.6, P.c5, labelSize( 12 ), 'left' );
					write( ctx, 'maker’s curves at 0.2, 0.5, 1 and 2 C', box.x + box.w, box.y + fs * 0.2, P.muted, labelSize( 12 ), 'right' );
					// once the cell is empty, what the model gave against what the maker measured
					if ( k >= 0 && done ) {

						write( ctx, resultText( cell.energy, RATES[ k ].wh ), box.x + 8, box.y + box.h - fs * 1.95, P.text, fs, 'left' );
						write( ctx, endText( cell.drawn * 1000, RATES[ k ].end ), box.x + 8, box.y + box.h - fs * 0.75, P.text, fs, 'left' );

					}

				}
			} );
			fig.slider( rateEl, 'rate', {
				label: 'Current drawn by the load',
				color: P.c2,
				map: ( t ) => Math.round( ( 0.2 + 1.8 * t ) * 100 ) / 100,
				unmap: ( c ) => ( c - 0.2 ) / 1.8,
				format: ( t ) => `${ ( ( 0.2 + 1.8 * t ) * C_RATE ).toFixed( 2 ) } amperes`
			} );
			return fig;

		}
	},
	{
		id: 'use-heat',
		title: 'Heat inside the cell',
		text: 'Every bit of voltage lost inside turns into heat at the current squared times the <span class="naz-c3">resistance</span>, which warms the <span class="naz-c1">winding</span> from within while the can hands it on to the air, and since that resistance climbs steeply in the cold, a cell started at −20 °C first sags almost to empty and then recovers as its own heat brings the resistance down, just as the maker’s cold curve does, while the cell’s heat capacity, how well the winding conducts across its turns and how fast the air cools the can are assumed or tuned rather than published.',
		controls: [ 'slider', 'slider' ],
		build( container, ampEl, airEl ) {

			const P = palette(), cell = new CellCircuit(), tones = heatTones();
			const xs = new Float32Array( TRACE ), ys = new Float32Array( TRACE ), makerXs = new Float32Array( TEMP_MAH.length + 1 ), makerYs = new Float32Array( TEMP_MAH.length + 1 );
			const box = { x: 0, y: 0, w: 0, h: 0 }, spiral = windingSpiral();
			const heatText = reading( '{0} W of heat', 2 ), rText = reading( 'R₀ + R₁ = {0} mΩ', 0 ), coreText = reading( 'core {0} °C', 1 ), surfaceText = reading( 'can {0} °C', 1 ), voltText = reading( '{0} V', 3 ), ampText = reading( '{0} A drawn', 2 );
			let count = 0, pause = 0, done = false, wide = true, next = 0;

			function restart( f ) {

				cell.reset( 1, f.params.air );
				cell.draw( f.params.rate * C_RATE );
				cell.step( 1e-3 );
				count = 0;
				pause = 0;
				done = false;
				next = 0;
				xs[ 0 ] = 0;
				ys[ 0 ] = cell.volts;
				count = 1;

			}

			/** The maker's curve at the air temperature chosen, or -1. */
			const printed = ( t, c ) => {

				if ( Math.abs( c - 1 ) > 0.026 ) return - 1;
				for ( let i = 0; i < TEMPS.length; i ++ ) if ( Math.abs( TEMPS[ i ].t - t ) < 1.5 ) return i;
				return - 1;

			};

			/** Checks the cell after each small step, records it and says when to stop. */
			const onStep = () => {

				if ( cell.volts <= CELL.cutoff || cell.soc <= 0 ) {

					xs[ count - 1 ] = cell.drawn * 1000;
					ys[ count - 1 ] = cell.volts;
					cell.stop();
					done = true;
					return true;

				}

				if ( cell.drawn * 1000 >= next && count < TRACE ) {

					xs[ count ] = cell.drawn * 1000;
					ys[ count ] = cell.volts;
					count ++;
					next = cell.drawn * 1000 + 4;

				}

				return false;

			};

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.75,
				animated: true,
				fixedStep: 1 / 60,
				label: 'A lithium-ion cell cut across and coloured by temperature as it discharges, with its terminal voltage traced over the maker’s discharge curves at five temperatures',
				params: { rate: 1, air: - 20 },
				setup: restart,
				onParam: restart,
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					if ( done ) {

						pause += h;
						if ( pause > 3 ) restart( f );
						return;

					}

					const hours = CAPACITY / ( f.params.rate * C_RATE );
					advance( cell, hours * 3600 / 16 * h, onStep );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 14 : 13 ), small = labelSize( 12 );
					// the cell cut across, to scale, coloured by the temperature at each radius
					const cx = wide ? W * 0.2 : W * 0.4, cy = wide ? H * 0.44 : H * 0.25, R = wide ? Math.min( W * 0.13, H * 0.27 ) : Math.min( W * 0.24, H * 0.15 ), s = R / ( CELL.radius * 1000 );
					const rings = 60;
					for ( let i = rings; i >= 1; i -- ) {

						const r = CELL.radius * i / rings;
						circle( ctx, cx, cy, R * i / rings, tones( cell.at( r - CELL.radius / rings / 2 ) ) );

					}

					// the bore round the centre pin and the inside of the pin are empty
					ctx.save();
					ctx.globalAlpha = 0.55;
					circle( ctx, cx, cy, 1.65 * s, P.paper );
					ctx.restore();
					circle( ctx, cx + 0.3 * s, cy, 1.25 * s, null, '#7A7A7A', Math.max( 1.5, 0.25 * s ) );
					// the winding, 0.41 mm a turn from the bore to the outside
					ctx.beginPath();
					for ( let i = 0; i < spiral.length; i += 2 ) i === 0 ? ctx.moveTo( cx + spiral[ i ] * s, cy + spiral[ i + 1 ] * s ) : ctx.lineTo( cx + spiral[ i ] * s, cy + spiral[ i + 1 ] * s );
					ctx.lineWidth = 1;
					ctx.strokeStyle = faded( P.ink, 0.38 );
					ctx.stroke();
					// the can
					circle( ctx, cx, cy, R - Math.max( 1, 0.08 * s ), null, '#8C8C8C', Math.max( 2, 0.16 * s ) );
					// heat leaving the can, in proportion to how much warmer the can is than the air
					const flux = CELL.cooling * ( cell.surface - cell.ambient ), length = Math.min( 1, Math.max( 0, flux / 900 ) ) * R * 0.4;
					ctx.save();
					ctx.globalAlpha *= smoothstep( 3, 8, length );
					for ( let i = 0; i < 4; i ++ ) {

						const a = ( i + 0.5 ) / 4 * TAU, c = Math.cos( a ), d = Math.sin( a );
						arrow( ctx, cx + c * ( R + 5 ), cy + d * ( R + 5 ), cx + c * ( R + 5 + length ), cy + d * ( R + 5 + length ), P.c1, ARROW_HEAT );

					}

					ctx.restore();

					// names, and the temperatures of the core and the can
					const lift = wide ? H * 0.1 : H * 0.045;
					name( ctx, 'can', cx + R * 0.26, cy - R * 0.966, cx + R * 0.35, cy - R - lift, small, 'left' );
					name( ctx, 'hollow centre pin', cx - 0.9 * s, cy - 0.9 * s, cx - R * 0.15, cy - R - lift, small, 'right' );
					name( ctx, 'winding, about 17 turns', cx - R * 0.2, cy + R * 0.6, cx + R * 0.1, cy + R + lift, small, 'left' );
					write( ctx, coreText( cell.core ), cx + R + 12, cy - fs * 0.7, P.c1, fs, 'left' );
					write( ctx, surfaceText( cell.surface ), cx + R + 12, cy + fs * 0.7, P.c1, fs, 'left' );
					scale( ctx, tones, wide ? W * 0.1 : W * 0.1, wide ? H * 0.9 : H * 0.5, wide ? W * 0.32 : W * 0.78 );

					// readings
					const rx = wide ? W * 0.53 : W * 0.06, ry = wide ? H * 0.05 : H * 0.59, step = fs * 1.35, col = wide ? W * 0.2 : W * 0.48;
					write( ctx, ampText( cell.amps ), rx, ry, P.text, fs, 'left' );
					write( ctx, heatText( cell.heat ), rx + col, ry, P.c1, fs, 'left' );
					write( ctx, voltText( cell.volts ), rx, ry + step, P.c2, fs, 'left' );
					write( ctx, rText( cell.resistance * 1000 ), rx + col, ry + step, P.c3, fs, 'left' );

					// the plot: the maker's 1 C curves at five temperatures and the model's trace
					box.x = wide ? W * 0.53 : W * 0.15;
					box.y = wide ? H * 0.25 : H * 0.7;
					box.w = wide ? W * 0.43 : W * 0.8;
					box.h = wide ? H * 0.57 : H * 0.22;
					axes( ctx, box, MAH_TICKS, VOLT_TICKS, DISCHARGE_RANGE, MAH_TEXT, VOLT_TEXT, 'charge drawn, mAh', 'volts' );
					const k = printed( f.params.air, f.params.rate );
					for ( let i = 0; i < TEMPS.length; i ++ ) {

						const r = TEMPS[ i ], n = r.volts.length;
						for ( let j = 0; j < n; j ++ ) {

							makerXs[ j ] = TEMP_MAH[ j ];
							makerYs[ j ] = r.volts[ j ];

						}

						makerXs[ n ] = r.end;
						makerYs[ n ] = CELL.cutoff;
						curve( ctx, box, DISCHARGE_RANGE, makerXs, makerYs, n + 1, i === k ? faded( P.ink, 0.6 ) : faded( P.ink, 0.18 ), i === k ? 2 : 1.3, DOTS );

					}

					if ( k >= 0 ) write( ctx, MAKER_TEMP_NAMES[ k ], px( box, DISCHARGE_RANGE, TEMPS[ k ].end ) - 6, py( box, DISCHARGE_RANGE, CELL.cutoff ) - fs * 0.2, P.text, small, 'right' );
					curve( ctx, box, DISCHARGE_RANGE, xs, ys, count, P.c2, 2.6 );
					circle( ctx, px( box, DISCHARGE_RANGE, cell.drawn * 1000 ), py( box, DISCHARGE_RANGE, cell.volts ), 5, P.c2, P.paper, 2 );
					write( ctx, 'maker’s curves at 1 C, −20 to 40 °C', box.x + box.w, box.y + fs * 0.2, P.muted, small, 'right' );

				}
			} );
			fig.slider( ampEl, 'rate', {
				label: 'Current drawn',
				color: P.c3,
				map: ( t ) => Math.round( ( 0.2 + 1.8 * t ) * 100 ) / 100,
				unmap: ( c ) => ( c - 0.2 ) / 1.8,
				format: ( t ) => `${ ( ( 0.2 + 1.8 * t ) * C_RATE ).toFixed( 2 ) } amperes`
			} );
			fig.slider( airEl, 'air', {
				label: 'Temperature of the air',
				color: P.c1,
				map: ( t ) => Math.round( - 20 + 60 * t ),
				unmap: ( v ) => ( v + 20 ) / 60,
				format: ( t ) => `${ Math.round( - 20 + 60 * t ) } degrees`
			} );
			return fig;

		}
	},
	{
		id: 'use-charge',
		title: 'Charging: constant current, then constant voltage',
		text: 'A charger first pushes a steady <span class="naz-c1">current</span> into the cell, so that the <span class="naz-c2">voltage</span> at its terminals sits above the rested voltage by what the resistance inside takes and climbs as the cell fills, and once it reaches 4.20 V the charger holds it there and lets the current fall away on its own until it is down to 65 mA, which on this model happens some minutes later than on the maker’s curves, drawn dotted, because its rested voltage was worked out from a discharge and sits a little low for a cell being charged.',
		controls: [ 'segmented', 'slider' ],
		build( container, tempEl, ampEl ) {

			const P = palette(), cell = new CellCircuit(), texts = partTexts(), points = new Float32Array( 8 );
			const ts = new Float32Array( TRACE ), vs = new Float32Array( TRACE ), is = new Float32Array( TRACE ), qs = new Float32Array( TRACE );
			const box = { x: 0, y: 0, w: 0, h: 0 }, g = { left: 0, right: 0, top: 0, bottom: 0, mid: 0, gap: 0, box: 0 };
			const timeText = reading( '{0} min', 0 ), voltText = reading( '{0} V', 3 ), ampText = reading( '{0} mA in', 0 ), inText = reading( '{0} mAh put in', 0 ), tempText = reading( 'cell at {0} °C', 1 ), switchText = reading( '4.20 V at {0} min, maker {1}', 1, 1 ), pushText = reading( '{0} A', 3 );
			let count = 0, pause = 0, done = false, wide = true, phase = 0, switched = - 1, mode = 0, next = 0;

			function restart( f ) {

				cell.reset( 0, CHARGES[ f.params.temp ].t );
				cell.push( f.params.rate * C_RATE );
				cell.step( 1e-3 );
				count = 0;
				pause = 0;
				done = false;
				switched = - 1;
				mode = 0;
				next = 0;
				record();

			}

			function record() {

				if ( count >= TRACE ) return;
				ts[ count ] = cell.time / 60;
				vs[ count ] = cell.volts;
				is[ count ] = - cell.amps * 1000;
				qs[ count ] = - cell.drawn * 1000;
				count ++;

			}

			/** Checks the cell after each small step, records it and says when to stop. */
			const onStep = () => {

				if ( mode === 0 && cell.volts >= CELL.full ) {

					cell.hold();
					mode = 1;
					switched = cell.time / 60;

				} else if ( mode === 1 && cell.held < CELL.taper ) {

					cell.stop();
					done = true;
					record();
					return true;

				}

				if ( cell.time / 60 >= next ) {

					record();
					next = cell.time / 60 + 200 / TRACE * 0.98;

				}

				return cell.time > 230 * 60;

			};

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.75,
				animated: true,
				fixedStep: 1 / 60,
				label: 'A charger feeding a lithium-ion cell at constant current and then constant voltage, with the voltage, current and charge put in traced against time over the maker’s charge curves',
				params: { temp: 1, rate: 0.5 },
				setup: restart,
				onParam: restart,
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					if ( done ) {

						pause += h;
						if ( pause > 3 ) restart( f );
						return;

					}

					// about sixteen seconds on screen for 200 minutes of charging
					advance( cell, 200 * 60 / 16 * h, onStep );
					phase += h * 40 * Math.sqrt( Math.abs( cell.amps ) );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 14 : 13 ), small = labelSize( 12 ), amps = done ? 0 : cell.amps, maker = CHARGES[ f.params.temp ];
					// the circuit: the cell on the left and the charger on the right
					g.top = wide ? H * 0.1 : H * 0.05;
					g.bottom = wide ? H * 0.62 : H * 0.36;
					g.left = wide ? W * 0.075 : W * 0.13;
					g.box = wide ? W * 0.27 : W * 0.58;
					g.right = wide ? W * 0.37 : W * 0.8;
					g.mid = ( g.top + g.bottom ) / 2;
					g.gap = ( g.bottom - g.top ) * 0.22;
					loopWires( ctx, g, points, phase, amps, fs );
					cellParts( ctx, g, cell, texts, fs );
					charger( ctx, g, mode, done, fs, pushText( f.params.rate * C_RATE ) );

					// the readings
					const rx = wide ? W * 0.1 : W * 0.06;
					let ry = wide ? H * 0.71 : H * 0.42;
					const step = fs * 1.35;
					write( ctx, done ? 'full: charging stopped' : mode === 0 ? 'constant current' : 'constant voltage, 4.20 V', rx, ry, P.text, fs, 'left' );
					write( ctx, timeText( cell.time / 60 ), rx, ry += step, P.text, fs, 'left' );
					write( ctx, voltText( cell.volts ), rx + ( wide ? W * 0.09 : W * 0.25 ), ry, P.c2, fs, 'left' );
					write( ctx, ampText( done ? 0 : - cell.amps * 1000 ), rx, ry += step, P.c1, fs, 'left' );
					write( ctx, inText( - cell.drawn * 1000 ), rx + ( wide ? W * 0.12 : W * 0.32 ), ry, P.c3, fs, 'left' );
					write( ctx, tempText( cell.mean ), rx, ry += step, P.text, fs, 'left' );
					if ( Math.abs( f.params.rate - 0.5 ) < 0.01 ) write( ctx, switchText( switched, maker.cv ), rx, ry += step, P.text, fs, 'left', smoothstep( 0, 0.5, switched ) );

					// the plot: volts on the left, milliamperes and mAh on the right, against minutes
					box.x = wide ? W * 0.5 : W * 0.15;
					box.y = wide ? H * 0.1 : H * 0.62;
					box.w = wide ? W * 0.42 : W * 0.72;
					box.h = wide ? H * 0.72 : H * 0.29;
					axes( ctx, box, MIN_TICKS, CHARGE_VOLTS, CHARGE_RANGE, MIN_TEXT, CHARGE_VOLT_TEXT, 'minutes', 'volts' );
					for ( let i = 0; i < MA_TICKS.length; i ++ ) write( ctx, MA_TEXT[ i ], box.x + box.w + 5, py( box, MA_RANGE, MA_TICKS[ i ] ), P.muted, labelSize( 13 ), 'left' );
					write( ctx, 'mA, mAh', box.x + box.w, box.y - fs * 1.1, P.text, labelSize( 13 ), 'right' );
					// the maker's curves: the whole 25 °C charge, and points read at the other two temperatures
					if ( f.params.temp === 1 ) {

						curve( ctx, box, CHARGE_RANGE, CHARGE_MIN, CHARGE_25.volts, CHARGE_MIN.length, faded( P.c2, 0.75 ), 2, DOTS );
						curve( ctx, box, MA_RANGE, CHARGE_MIN, CHARGE_25.ma, CHARGE_MIN.length, faded( P.c1, 0.75 ), 2, DOTS );
						curve( ctx, box, MA_RANGE, CHARGE_MIN, CHARGE_25.mah, CHARGE_MIN.length, faded( P.c3, 0.75 ), 2, DOTS );

					} else {

						for ( let i = 0; i < maker.at.length; i ++ ) circle( ctx, px( box, CHARGE_RANGE, maker.at[ i ] ), py( box, CHARGE_RANGE, maker.volts[ i ] ), 3.5, P.paper, P.c2, 1.6 );
						circle( ctx, px( box, CHARGE_RANGE, maker.cv ), py( box, CHARGE_RANGE, CELL.full ), 3.5, P.paper, P.c2, 1.6 );
						circle( ctx, px( box, MA_RANGE, 120 ), py( box, MA_RANGE, maker.ma120 ), 3.5, P.paper, P.c1, 1.6 );
						circle( ctx, px( box, MA_RANGE, maker.cv ), py( box, MA_RANGE, maker.cvMah ), 3.5, P.paper, P.c3, 1.6 );
						circle( ctx, px( box, MA_RANGE, maker.endMin ), py( box, MA_RANGE, maker.end ), 3.5, P.paper, P.c3, 1.6 );

					}

					// where the maker's voltage reaches 4.20 V
					const sx = px( box, CHARGE_RANGE, maker.cv );
					line( ctx, sx, box.y, sx, box.y + box.h, faded( P.ink, 0.35 ), 1.2, DASH );
					write( ctx, 'maker 4.20 V', sx - 4, box.y + box.h - fs * 0.8, P.muted, small, 'right' );
					curve( ctx, box, MA_RANGE, ts, qs, count, P.c3, 2.4 );
					curve( ctx, box, MA_RANGE, ts, is, count, P.c1, 2.4 );
					curve( ctx, box, CHARGE_RANGE, ts, vs, count, P.c2, 2.6 );
					if ( count > 0 ) {

						const t = ts[ count - 1 ];
						circle( ctx, px( box, CHARGE_RANGE, t ), py( box, CHARGE_RANGE, vs[ count - 1 ] ), 4.5, P.c2, P.paper, 2 );
						circle( ctx, px( box, MA_RANGE, t ), py( box, MA_RANGE, is[ count - 1 ] ), 4.5, P.c1, P.paper, 2 );
						circle( ctx, px( box, MA_RANGE, t ), py( box, MA_RANGE, qs[ count - 1 ] ), 4.5, P.c3, P.paper, 2 );

					}

					write( ctx, f.params.temp === 1 ? 'maker’s curves, dotted' : 'maker’s readings, circles', box.x + box.w, box.y + box.h - fs * 0.8, P.muted, small, 'right' );

				}
			} );
			fig.segmented( tempEl, 'temp', [ '0 °C', '25 °C', '45 °C' ], { label: 'Temperature while charging', index: 1 } );
			fig.slider( ampEl, 'rate', {
				label: 'Charging current',
				color: P.c1,
				map: ( t ) => Math.round( ( 0.25 + 0.25 * t ) * 100 ) / 100,
				unmap: ( c ) => ( c - 0.25 ) / 0.25,
				format: ( t ) => `${ ( ( 0.25 + 0.25 * t ) * C_RATE ).toFixed( 2 ) } amperes`
			} );
			return fig;

		}
	}
];

const RATE_NAMES = [ '0.2 C', '0.5 C', '1 C', '2 C' ];
const MAKER_TEMP_NAMES = [ 'maker, 40 °C', 'maker, 25 °C', 'maker, 0 °C', 'maker, −10 °C', 'maker, −20 °C' ];
const MIN_TICKS = [ 0, 50, 100, 150, 200 ], MIN_TEXT = [ '0', '50', '100', '150', '200' ];
const CHARGE_VOLTS = [ 3, 3.5, 4 ], CHARGE_VOLT_TEXT = [ '3.0', '3.5', '4.0' ], CHARGE_RANGE = [ 0, 210, 2.6, 4.4 ];
const MA_TICKS = [ 0, 1000, 2000, 3000 ], MA_TEXT = [ '0', '1000', '2000', '3000' ], MA_RANGE = [ 0, 210, 0, 3600 ];

/**
 * The winding as a spiral in millimetres about the cell's axis, 0.41 mm further out at every turn, from the bore at 1.65 mm
 * to the outside at 8.78 mm.
 *
 * @return {Float32Array} x, y pairs.
 */
function windingSpiral() {

	const pitch = 0.41, from = 1.65, to = 8.78, turns = ( to - from ) / pitch, n = Math.ceil( turns * 90 ), out = new Float32Array( ( n + 1 ) * 2 );
	for ( let i = 0; i <= n; i ++ ) {

		const a = turns * TAU * i / n, r = from + pitch * a / TAU;
		out[ i * 2 ] = r * Math.cos( a );
		out[ i * 2 + 1 ] = r * Math.sin( a );

	}

	return out;

}

const HEAT_LOW = - 25, HEAT_HIGH = 65;

/**
 * Colours for temperatures from −25 to 65 °C, blue for cold through the paper's tone to orange and red for hot, made once as
 * a table so that colouring the cell creates nothing.
 *
 * @return {function(number):string}
 */
function heatTones() {

	const stops = [ '#2F5F9E', '#7FAED6', '#E6E1D3', '#F2B266', '#E0602F', '#A3283A' ], table = [];
	for ( let i = 0; i <= 180; i ++ ) {

		const x = i / 180 * ( stops.length - 1 ), j = Math.min( stops.length - 2, Math.floor( x ) );
		table.push( mix( stops[ j ], stops[ j + 1 ], x - j ) );

	}

	const tone = ( celsius ) => table[ Math.round( 180 * Math.min( 1, Math.max( 0, ( celsius - HEAT_LOW ) / ( HEAT_HIGH - HEAT_LOW ) ) ) ) ];
	return tone;

}

/**
 * The colour scale under the cell, with a few temperatures written on it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {function(number):string} tones
 * @param {number} x
 * @param {number} y
 * @param {number} w
 */
function scale( ctx, tones, x, y, w ) {

	const P = palette(), n = 45, size = labelSize( 12 );
	for ( let i = 0; i < n; i ++ ) {

		ctx.fillStyle = tones( HEAT_LOW + ( HEAT_HIGH - HEAT_LOW ) * ( i + 0.5 ) / n );
		ctx.fillRect( x + w * i / n, y - 4, w / n + 0.6, 8 );

	}

	for ( let i = 0; i < SCALE_MARKS.length; i ++ ) {

		const sx = x + w * ( SCALE_MARKS[ i ] - HEAT_LOW ) / ( HEAT_HIGH - HEAT_LOW );
		line( ctx, sx, y + 4, sx, y + 7, faded( P.ink, 0.5 ), 1 );
		write( ctx, SCALE_TEXT[ i ], sx, y + 7 + size * 0.7, P.muted, size );

	}

	write( ctx, '°C', x + w + 6, y, P.muted, size, 'left' );

}

const SCALE_MARKS = [ - 20, 0, 20, 40, 60 ], SCALE_TEXT = [ '−20', '0', '20', '40', '60' ];

/**
 * A name joined to the point it names by a thin leader.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - The point named.
 * @param {number} y
 * @param {number} lx - Where the name is written.
 * @param {number} ly
 * @param {number} size
 * @param {string} align - 'left' writes the name from the leader's end onwards, 'right' up to it.
 */
function name( ctx, text, x, y, lx, ly, size, align ) {

	const P = palette();
	line( ctx, x, y, lx, ly, faded( P.ink, 0.5 ), 1 );
	circle( ctx, x, y, 2.2, P.ink );
	write( ctx, text, lx, ly - size * 0.75, P.text, size, align );

}

/**
 * The charger, a box holding a steady current source and a 4.20 V source, the one in use drawn in colour.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Loop} g
 * @param {number} mode - 0 while the current is held, 1 while the voltage is.
 * @param {boolean} done
 * @param {number} fs
 * @param {string} amps - The current it pushes, as text.
 */
function charger( ctx, g, mode, done, fs, amps ) {

	const P = palette(), x = g.right, r = ( g.bottom - g.top ) * 0.085, y0 = g.mid - g.gap, y1 = g.mid + g.gap, cc = ! done && mode === 0, cv = ! done && mode === 1;
	ctx.fillStyle = P.paper;
	ctx.fillRect( x - r * 3.2, y0, r * 6.4, y1 - y0 );
	ctx.strokeStyle = faded( P.ink, 0.6 );
	ctx.lineWidth = 1.4;
	ctx.strokeRect( x - r * 3.2, y0, r * 6.4, y1 - y0 );
	write( ctx, 'charger', x, y0 - fs * 0.7, P.text, fs );
	// the constant current on the left and the constant voltage on the right, each between the box's top and bottom
	const a = x - r * 1.6, b = x + r * 1.6, m = g.mid, ink = faded( P.ink, 0.3 );
	line( ctx, a, y0, a, m - r, cc ? P.ink : ink, 2 );
	line( ctx, a, m + r, a, y1, cc ? P.ink : ink, 2 );
	circle( ctx, a, m, r, P.paper, cc ? P.c1 : ink, 2.2 );
	arrow( ctx, a, m + r * 0.6, a, m - r * 0.62, cc ? P.c1 : ink, ARROW_SMALL );
	line( ctx, b, y0, b, m - r * 0.5, cv ? P.ink : ink, 2 );
	line( ctx, b, m + r * 0.5, b, y1, cv ? P.ink : ink, 2 );
	cellSymbol( ctx, b, m, r * 0.9, cv ? P.c2 : ink );
	write( ctx, amps, a, y1 + fs * 0.8, cc ? P.c1 : P.muted, labelSize( 12 ) );
	write( ctx, '4.20 V', b, y1 + fs * 0.8, cv ? P.c2 : P.muted, labelSize( 12 ) );

}
