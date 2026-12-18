// The magnet and the push: a cell across the terminals pushes the cone out and holds it, the ring magnet and its steel gather
// their field into a narrow gap, and the coil sitting in that gap is pushed along the axis, by a force that falls once the ends
// of the coil leave the gap. Every size comes from the driver's fact sheet; those that are not published are marked assumed.
import { Group, Vector3 } from 'naz.js';
import { Figure, Projection, Section, circle, dimension, faded, font, forceArrow, labelSize, line, mix, palette, parts, reading, recolor, sculpt, smoothstep, tone, vectorArrow, write } from 'naz.js/explain';
import { stage, part, STEEL } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { COPPER, CrossSection, FERRITE, FieldLines, chevron, cutKeeper, note, strength } from '../motor/magnets.js';
import { cellModel } from '../torch/battery.js';
import { GAP as MODEL_GAP, STATIONS, SpeakerModel } from './model.js';

const TAU = Math.PI * 2, SIDES = [ - 1, 1 ], STOPS = [ - 4, 4 ];

// --- the driver's numbers -----------------------------------------------------------------------------------------------------

/**
 * The motor and coil of the VISATON W 100 S 8 ohm in millimetres, as the field solver and the close views of the gap use them:
 * the axis along +Y, the front (where the sound leaves) towards +Y and the front face of the flange at y = 0. The whole speaker
 * is the article's shared model; these are the same sizes from the same fact sheet, with their kind in the comments.
 */
export const SPEAKER = {
	// exact: overall depth 54 to the back of the back plate; magnet Ø70 (exact) by 10.6 (measured) with a Ø32 bore (assumed);
	// front plate 4 thick (exact) and Ø64.5 (measured); back plate 3.8 thick and Ø64.5 (measured)
	back: - 54, backPlate: 3.8, magnet: { outer: 35, inner: 16, thick: 10.6 }, plate: { radius: 32.25, thick: 4 },
	// assumed: pole Ø19 and front-plate hole Ø21, a gap of mean diameter 20 that fits the flux check
	pole: 9.5, hole: 10.5,
	// exact: a 20 mm coil 8 high; assumed: a former 0.08 thick with its inside at r 9.7, the winding outside it, and the light
	// collar that carries it on to the cone's neck 25.4 behind the face
	coil: { height: 8, former: 9.7, wall: 0.08, neck: - 25.4 }
};

const S = SPEAKER;
/** Heights of the motor's faces: back of the back plate, back plate to magnet, magnet to front plate, front of the front plate. */
const Y0 = S.back, Y1 = Y0 + S.backPlate, Y2 = Y1 + S.magnet.thick, Y3 = Y2 + S.plate.thick;
/** The middle of the gap, where the middle of the coil sits at rest, and the middle of the motor, about which the field is solved. */
const GAP = ( Y2 + Y3 ) / 2, MIDDLE = ( Y0 + Y3 ) / 2;

/** Exact: force factor T m, resistance Ω, inductance H; derived from exact values: suspension stiffness N/m and loss N s/m. */
const BL = 4.29, RE = 6.7, LE = 0.9e-3, MMS = 0.0047, KMS = 1 / 1.358e-3, RMS = 0.679;
/** Derived: the linear range, ±2 mm, from the 8 mm coil over the 4 mm plate; exact: the stop at ±4 mm. */
const XMAX = 2, XMECH = 4;
/** One alkaline cell, its voltage and the resistance inside it, as the torch article's cell gives them. */
const CELL_VOLTS = 1.5, CELL_OHMS = 0.14, CELL_STATES = [ 0, CELL_VOLTS, - CELL_VOLTS ];

const FORMER = '#C9A65A', COLLAR = '#E6E0D2';

/**
 * The push per ampere on the coil when the cone is `x` mm from rest, by the plain rule that counts the turns inside the plate:
 * all of the plate's 4 mm is filled with winding until an end of the 8 mm winding reaches the plate's edge at 2 mm, and after
 * that the share left falls in step.
 *
 * @param {number} x - mm.
 * @return {number} T m.
 */
export function overhang( x ) {

	const a = Math.abs( x );
	return a <= XMAX ? BL : BL * Math.max( 0, S.coil.height / 2 + S.plate.thick / 2 - a ) / S.plate.thick;

}

// --- shapes for revolving -----------------------------------------------------------------------------------------------------

/**
 * Puts a closed profile in the order `parts.revolve` needs for its faces to look outwards, and closes it.
 *
 * @param {Array<Array<number>>} p - [ radius, y ] points.
 * @return {Array<Array<number>>}
 */
function closed( p ) {

	let area = 0;
	for ( let i = 0; i < p.length; i ++ ) {

		const a = p[ i ], b = p[ ( i + 1 ) % p.length ];
		area += a[ 0 ] * b[ 1 ] - b[ 0 ] * a[ 1 ];

	}

	const out = area < 0 ? p.slice().reverse() : p.slice();
	const a = out[ 0 ], b = out[ out.length - 1 ];
	if ( a[ 0 ] !== b[ 0 ] || a[ 1 ] !== b[ 1 ] ) out.push( a );
	return out;

}

/**
 * A ring of rectangular section with its corners broken, as a closed profile.
 *
 * @param {number} r0
 * @param {number} r1
 * @param {number} y0
 * @param {number} y1
 * @param {number} [c=0] - Chamfer.
 * @return {Array<Array<number>>}
 */
function block( r0, r1, y0, y1, c = 0 ) {

	if ( r0 === 0 ) return closed( [[ 0, y0 ], [ r1 - c, y0 ], [ r1, y0 + c ], [ r1, y1 - c ], [ r1 - c, y1 ], [ 0, y1 ]] );
	return closed( c > 0 ? [[ r0 + c, y0 ], [ r1 - c, y0 ], [ r1, y0 + c ], [ r1, y1 - c ], [ r1 - c, y1 ], [ r0 + c, y1 ], [ r0, y1 - c ], [ r0, y0 + c ]] : [[ r0, y0 ], [ r1, y0 ], [ r1, y1 ], [ r0, y1 ]] );

}

// --- the parts --------------------------------------------------------------------------------------------------------------

/**
 * The motor: the back plate with the pole rising from it, the ferrite ring and the front plate, as closed profiles.
 *
 * @return {{pole: Array, magnet: Array, plate: Array}}
 */
function motorProfiles() {

	const R = S.plate.radius, p = S.pole;
	return {
		pole: closed( [[ 0, Y0 ], [ R - 0.4, Y0 ], [ R, Y0 + 0.4 ], [ R, Y1 - 0.3 ], [ R - 0.3, Y1 ], [ p + 0.6, Y1 ], [ p, Y1 + 0.6 ], [ p, Y3 - 0.3 ], [ p - 0.3, Y3 ], [ 0, Y3 ]] ),
		magnet: block( S.magnet.inner, S.magnet.outer, Y1, Y2, 0.5 ),
		plate: block( S.hole, R, Y2, Y3, 0.3 )
	};

}

/**
 * The layout of the winding: two layers of wire wound round the former, `perLayer` turns in the first across the 8 mm and
 * one fewer in the second, which lies in the hollows of the first; two layers bring both leads out at the same end. The maker
 * publishes only the coil's diameter and height; the number of turns is found from the solved field so that the push per
 * ampere at rest is the maker's 4.29 T m, and the wire's pitch then follows from the height.
 *
 * @param {number} perLayer
 * @return {{d: number, turns: Array<Array<number>>, inner: number, outer: number}} Wire pitch, every turn's [ radius, height at
 *     rest ] and the radii the winding fills.
 */
export function winding( perLayer ) {

	const d = S.coil.height / perLayer, inner = S.coil.former + S.coil.wall, turns = [];
	for ( let layer = 0; layer < 2; layer ++ ) {

		const r = inner + d / 2 + layer * d * 0.87, shift = layer % 2 === 0 ? 0 : d / 2;
		for ( let k = 0; k < perLayer - ( layer % 2 ); k ++ ) turns.push( [ r, GAP - S.coil.height / 2 + d / 2 + shift + k * d ] );

	}

	return { d, turns, inner, outer: inner + d * ( 1 + 0.87 ) };

}

/**
 * The winding as one ring per column of turns, so that each column can be coloured by whether it sits in the gap: a band as
 * wide as the two layers, with the outer layer's wire standing out as a ridge.
 *
 * @param {Object} w - From `winding`.
 * @return {Array<BufferGeometry>} From the back of the winding to the front, at rest.
 */
function windingColumns( w ) {

	const out = [], n = Math.round( S.coil.height / w.d ), r0 = w.inner, ridge = w.outer - w.d / 2;
	for ( let k = 0; k < n; k ++ ) {

		const y0 = GAP - S.coil.height / 2 + k * w.d, p = [[ r0, y0 ], [ ridge, y0 ]];
		for ( let i = 1; i < 8; i ++ ) {

			const a = - Math.PI / 2 + Math.PI * i / 8;
			p.push( [ ridge + w.d / 2 * Math.cos( a ), y0 + w.d / 2 + w.d / 2 * Math.sin( a ) ] );

		}

		p.push( [ ridge, y0 + w.d ], [ r0, y0 + w.d ] );
		out.push( parts.revolve( closed( p ), 96 ) );

	}

	return out;

}

/**
 * The motor's three parts as meshes.
 *
 * @return {{pole: Mesh, magnet: Mesh, plate: Mesh, all: Array<Mesh>}}
 */
function motorMeshes() {

	const p = motorProfiles();
	const pole = part( parts.revolve( p.pole, 128 ), STEEL ), magnet = part( parts.revolve( p.magnet, 128 ), FERRITE ), plate = part( parts.revolve( p.plate, 128 ), STEEL );
	return { pole, magnet, plate, all: [ pole, magnet, plate ] };

}

/** Adds the motor's parts to a section, each hatched its own way. */
function cutMotor( section, m ) {

	section.add( m.pole, { angle: 45, spacing: 1.2 } ).add( m.magnet, { angle: - 45, spacing: 1.6 } ).add( m.plate, { angle: - 45, spacing: 1.2 } );

}

/**
 * The parts that move with the cone and sit in the gap: the winding, its former and the light collar above it.
 *
 * @param {Object} w - From `winding`.
 * @return {{group: Group, columns: Array<Mesh>, former: Mesh, collar: Mesh}}
 */
function movingMeshes( w ) {

	const group = new Group(), top = GAP + S.coil.height / 2;
	const columns = windingColumns( w ).map( ( g ) => part( g, COPPER, { threshold: 70 } ) );
	const former = part( parts.revolve( block( S.coil.former, S.coil.former + S.coil.wall, GAP - S.coil.height / 2 - 0.25, top + 2.6 ), 96 ), FORMER );
	const collar = part( parts.revolve( block( S.coil.former, S.coil.former + 0.2, top + 2.6, S.coil.neck ), 96 ), COLLAR );
	group.add( ...columns, former, collar );
	return { group, columns, former, collar };

}

// --- the field of the motor, solved -------------------------------------------------------------------------------------------

/** Positions from `lo` to `hi` evenly `step` apart, then growing by `grow` each step out to `far` beyond each end that has one. */
function gradedAxis( lo, hi, step, far, grow, below ) {

	const out = [];
	for ( let v = lo; v <= hi + 1e-9; v += step ) out.push( Math.round( v * 1e6 ) / 1e6 );
	let d = step, v = hi;
	while ( v < far ) {

		d *= grow;
		v += d;
		out.push( v );

	}

	if ( below ) {

		d = step;
		v = lo;
		while ( v > - far ) {

			d *= grow;
			v -= d;
			out.unshift( v );

		}

	}

	return Float64Array.from( out );

}

/**
 * The magnetic field of a motor with round symmetry, solved on the plane through its axis. The motor chapter's solver works on
 * a flat section; the same equations hold round an axis once each cell's reluctivity is divided by its distance r from the axis
 * and its remanence multiplied by r, and the flux function it then finds is r times the field's circular potential, so that
 * its contours are the field lines and 2π times its difference between two points is the flux through the ring between them.
 * Distances are in millimetres along the axis (z, from the middle of the motor) and out from it (r), fields in tesla.
 */
export class RoundSection extends CrossSection {

	constructor() {

		super( { step: 1, fine: 1, outer: 3, grow: 2 } );
		this.xs = gradedAxis( - 16, 28, 0.2, 130, 1.13, true );
		this.ys = gradedAxis( 0, 40, 0.25, 130, 1.13, false );
		const nx = this.nx = this.xs.length, ny = this.ny = this.ys.length, N = nx * ny, E = ( nx - 1 ) * ( ny - 1 );
		for ( const k of [ 'nu', 'brx', 'bry' ] ) this[ k ] = new Float64Array( E );
		for ( const k of [ 'A', '_d', '_e', '_n', '_s', '_l', '_r', '_z', '_p', '_q' ] ) this[ k ] = new Float64Array( N );

	}

	/**
	 * @param {function(number, number, Float64Array):void} material - Receives z and r and writes the relative reluctivity and
	 *     the axial and radial remanence.
	 */
	setRound( material ) {

		this.setMaterials( ( z, r, out ) => {

			material( z, r, out );
			out[ 0 ] /= r;
			out[ 1 ] *= r;
			out[ 2 ] *= r;

		} );

	}

	/**
	 * The field at a point.
	 *
	 * @param {Float64Array} A
	 * @param {number} z
	 * @param {number} r
	 * @param {Float64Array} out - Receives the axial and radial field, T.
	 * @return {Float64Array}
	 */
	at( A, z, r, out ) {

		this.field( A, z, Math.max( r, 0.05 ), out );
		const q = Math.max( Math.abs( r ), 0.05 );
		out[ 0 ] /= q;
		out[ 1 ] /= q;
		return out;

	}

	/**
	 * The flux function at a point, by interpolation: the flux through the circle of radius r at height z is 2π times it.
	 *
	 * @param {Float64Array} A
	 * @param {number} z
	 * @param {number} r
	 * @return {number} T mm².
	 */
	psi( A, z, r ) {

		const { xs, ys, nx } = this, i = CrossSection.cell( xs, z ), j = CrossSection.cell( ys, r ), k = j * nx + i;
		const u = ( z - xs[ i ] ) / ( xs[ i + 1 ] - xs[ i ] ), v = ( r - ys[ j ] ) / ( ys[ j + 1 ] - ys[ j ] );
		return ( A[ k ] * ( 1 - u ) + A[ k + 1 ] * u ) * ( 1 - v ) + ( A[ k + nx ] * ( 1 - u ) + A[ k + nx + 1 ] * u ) * v;

	}

}

/** Relative permeability taken for the soft steel of the plates and pole (assumed: unsaturated), and for the ferrite. */
const STEEL_MU = 1000, FERRITE_MU = 1.05;

/** Motor heights measured from its middle, as the solver uses them. */
const Z = { back: Y0 - MIDDLE, magnet: Y1 - MIDDLE, plate: Y2 - MIDDLE, front: Y3 - MIDDLE };

/** Heights the front plate is lifted to in the figure that takes it away, mm; the field in between is blended. */
const LIFTS = [ 0, 0.5, 1, 2, 3.5, 6, 9, 14 ];

/**
 * The materials of the motor for the solver.
 *
 * @param {boolean} steel - With the plates and pole, or the ring alone.
 * @param {number} lift - How far the front plate is lifted off the ring, mm.
 * @return {function(number, number, Float64Array):void}
 */
function motorMaterials( steel, lift ) {

	return ( z, r, out ) => {

		if ( r >= S.magnet.inner && r <= S.magnet.outer && z >= Z.magnet && z <= Z.plate ) {

			// magnetised along the axis, north face forwards, at unit remanence; the solution is scaled afterwards
			out[ 0 ] = 1 / FERRITE_MU;
			out[ 1 ] = 1;

		} else if ( steel && ( ( r <= S.plate.radius && z >= Z.back && z <= Z.magnet ) || ( r <= S.pole && z >= Z.magnet && z <= Z.front ) ) ) out[ 0 ] = 1 / STEEL_MU;
		else if ( steel && r >= S.hole && r <= S.plate.radius && z >= Z.plate + lift && z <= Z.front + lift ) out[ 0 ] = 1 / STEEL_MU;

	};

}

/**
 * Every state of the motor the figures show, solved one after another a little at a time while a figure that needs them is on
 * screen: the whole motor first, which fixes the ring's strength, then the ring alone, then the front plate lifted step by step.
 */
export const FIELD = {
	states: null,
	/** The ring's remanence that gives the maker's 1 T in the gap, T; found once the whole motor is solved. */
	remanence: 0,
	scaled: 0,
	_b: new Float64Array( 2 ),

	/** Makes the states the first time a figure asks. */
	start() {

		if ( this.states ) return;
		this.states = [ { name: 'whole', steel: true, lift: 0 }, { name: 'alone', steel: false, lift: 0 }, ...LIFTS.slice( 1 ).map( ( lift ) => ( { name: 'lift', steel: true, lift } ) ) ];
		for ( const s of this.states ) s.done = false;

	},

	/**
	 * Carries the solving on for about `ms` milliseconds.
	 *
	 * @param {number} ms
	 * @param {number} upTo - Solve only the first this many states.
	 * @return {boolean} Whether those are all done.
	 */
	work( ms, upTo ) {

		this.start();
		const t0 = performance.now();
		for ( let k = 0; k < upTo; k ++ ) {

			const s = this.states[ k ];
			if ( s.done ) continue;
			if ( ! s.section ) {

				s.section = new RoundSection();
				s.section.setRound( motorMaterials( s.steel, s.lift ) );

			}

			const left = ms - ( performance.now() - t0 );
			if ( left <= 0 ) return false;
			if ( ! s.section.solve( left, 1e-6 ) ) return false;
			if ( k === 0 ) this.remanence = 1 / this.gap( s.section.A, s.section, 0 );
			const A = s.section.A;
			for ( let i = 0; i < A.length; i ++ ) A[ i ] *= this.remanence;
			s.done = true;

		}

		return true;

	},

	/** The state at an index, once solved. */
	get( k ) {

		return this.states && this.states[ k ].done ? this.states[ k ] : null;

	},

	/**
	 * The mean field across the gap where it is at rest, inwards from the plate to the pole, at the gap's mean radius.
	 *
	 * @param {Float64Array} A
	 * @param {RoundSection} section
	 * @return {number} T.
	 */
	gap( A, section ) {

		let sum = 0;
		for ( let k = 0; k <= 40; k ++ ) sum -= section.at( A, Z.plate + ( Z.front - Z.plate ) * k / 40, ( S.pole + S.hole ) / 2, this._b )[ 1 ];
		return sum / 41;

	},

	/**
	 * The flux that crosses the gap's mean circle between the faces of the plate at rest.
	 *
	 * @param {Float64Array} A
	 * @param {RoundSection} section
	 * @return {number} µWb.
	 */
	flux( A, section ) {

		const r = ( S.pole + S.hole ) / 2;
		return TAU * ( section.psi( A, Z.front, r ) - section.psi( A, Z.plate, r ) );

	},

	/**
	 * The push per ampere on a winding whose turns are at [ radius, height ] when the cone is `x` mm out: each turn's length
	 * times the radial field where it is.
	 *
	 * @param {Float64Array} A
	 * @param {RoundSection} section
	 * @param {Array<Array<number>>} turns
	 * @param {number} x
	 * @return {number} T m.
	 */
	bl( A, section, turns, x ) {

		let sum = 0;
		for ( const [ r, y ] of turns ) sum -= TAU * r * 1e-3 * section.at( A, y + x - MIDDLE, r, this._b )[ 1 ];
		return sum;

	}
};

/**
 * Draws the field lines of a solved motor into a set of lines, as contours of its flux function `step` apart, each fading where
 * the field is weak and before it reaches `reach` mm from `centre`.
 *
 * @param {RoundSection} section
 * @param {Float64Array} A
 * @param {FieldLines} lines
 * @param {number} step - Flux function between lines, T mm²; the flux between neighbouring lines is 2π times this, µWb.
 * @param {number} reach
 * @param {number} [cz=0] - Where the middle of the view is along the axis, from the middle of the motor.
 */
function drawLines( section, A, lines, step, reach, cz = 0 ) {

	const b = _lineB;
	section.contour( A, step, lines, 0, () => 1, ( z, r ) => {

		section.at( A, z, r, b );
		return strength( Math.hypot( b[ 0 ], b[ 1 ] ), 0.004, 0.06 ) * ( 1 - smoothstep( reach * 0.8, reach, Math.hypot( z - cz, r ) ) );

	} );

}

const _lineB = new Float64Array( 2 );

/**
 * The field lines of the motor placed in a model whose axis is Y: the solver's axis becomes Y and its radius X, just in front of
 * the cut through the axis.
 *
 * @param {number} capacity
 * @return {FieldLines}
 */
function motorLines( capacity ) {

	const lines = new FieldLines( capacity, { color: palette().c3, width: 1.25 } );
	lines.rotation.z = Math.PI / 2;
	lines.position.set( 0, MIDDLE, 0.05 );
	return lines;

}

// --- drawing help ---------------------------------------------------------------------------------------------------------------

/**
 * A holder that turns a model whose axis is Y so that its axis lies across the figure with its front to the left.
 *
 * @param {Group} model
 * @return {Group}
 */
function lying( model ) {

	const g = new Group();
	g.add( model );
	model.rotation.z = Math.PI / 2;
	return g;

}

/** The scale of the inset being drawn: its box, pixels per millimetre and the corner its drawing starts from. */
const INSET = { x: 0, y: 0, h: 0, k: 1, left: 0, r0: 6.2 };
const ix = ( y ) => INSET.x + ( INSET.left - y ) * INSET.k, iy = ( r ) => INSET.y + INSET.h - ( r - INSET.r0 ) * INSET.k;

/** A rectangle of the inset from height y0 to y1 along the axis and radius ra to rb, filled and outlined. */
function insetRect( ctx, y0, y1, ra, rb, color, ink ) {

	const x = Math.min( ix( y0 ), ix( y1 ) ), w = Math.abs( ix( y1 ) - ix( y0 ) ), top = iy( rb ), h = iy( ra ) - iy( rb );
	ctx.fillStyle = color;
	ctx.fillRect( x, top, w, h );
	ctx.strokeStyle = ink;
	ctx.strokeRect( x, top, w, h );

}

/**
 * The gap drawn large in a corner of a figure, cut through the axis with the front to the left: the end of the pole, the front
 * plate, the former and the winding's turns where the cone has carried them, the line where the winding's front end sits at
 * rest, and, if they are given, the push on the coil and the suspension's pull back.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {number} x - How far the cone is out, mm.
 * @param {Object} w - From `winding`.
 * @param {?number} push - The push on the coil, N, or null.
 * @param {number} pull - The suspension's force on the moving parts, N, forwards positive.
 * @param {number} magnify - How many times larger than the main view this is drawn.
 * @param {boolean} [highlight=false] - Colour the turns that lie between the faces of the plate.
 */
function gapInset( ctx, box, x, w, push, pull, magnify, highlight = false ) {

	const P = palette(), span = 15, k = box.w / span, size = labelSize( 13 ), ink = faded( P.ink, 0.6 );
	INSET.x = box.x;
	INSET.y = box.y;
	INSET.h = box.h;
	INSET.k = k;
	INSET.left = GAP + span / 2 + 0.5;
	ctx.save();
	ctx.beginPath();
	ctx.roundRect( box.x, box.y, box.w, box.h, 6 );
	ctx.fillStyle = P.paper;
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = faded( P.ink, 0.35 );
	ctx.stroke();
	ctx.clip();
	insetRect( ctx, Y1 - 4, Y3, 0, S.pole, '#DADADA', ink );
	insetRect( ctx, Y2, Y3, S.hole, 30, '#DADADA', ink );
	insetRect( ctx, Y1 - 4, Y2, S.magnet.inner, 30, FERRITE, ink );
	// the former and the turns, carried by the cone
	insetRect( ctx, GAP - S.coil.height / 2 - 0.25 + x, GAP + S.coil.height / 2 + 6 + x, S.coil.former, S.coil.former + S.coil.wall, FORMER, ink );
	const rad = Math.max( 0.6, w.d / 2 * k * 0.92 ), rim = faded( P.ink, 0.5 );
	for ( let i = 0; i < w.turns.length; i ++ ) {

		const r = w.turns[ i ][ 0 ], y = w.turns[ i ][ 1 ] + x, inside = highlight && y >= Y2 && y <= Y3;
		circle( ctx, ix( y ), iy( r ), rad, inside ? P.c0 : COPPER, rim, 0.6 );

	}

	// where the winding's front end sits at rest
	const rest = ix( GAP + S.coil.height / 2 ), now = ix( GAP + S.coil.height / 2 + x ), ry = iy( w.outer + 0.9 );
	line( ctx, rest, iy( w.inner - 0.4 ), rest, ry - 4, P.muted, 1, DASH );
	if ( Math.abs( x ) > 0.05 ) dimension( ctx, rest, ry, now, ry, P.text, 1.2 );
	if ( push !== null ) {

		// the push on the coil, and the pull of the suspension that balances it
		// drawn from the winding's front end, below it in front of the pole
		const cx = ix( GAP + S.coil.height / 2 + x ), mid = iy( 8.9 ), scale = k * 1.6;
		forceArrow( ctx, cx, mid, cx - push * scale, mid, tone( P.c5 ), 0.7 );
		forceArrow( ctx, cx, mid + 14, cx - pull * scale, mid + 14, tone( P.c2 ), 0.7 );

	}

	ctx.restore();
	write( ctx, 'pole', ix( Y3 - 4.5 ), iy( 7.4 ), P.muted, size );
	write( ctx, 'front plate', ix( GAP ), iy( 13 ), P.muted, size );
	write( ctx, larger( magnify ), box.x + 6, box.y + size * 0.9, P.muted, size, 'left' );

}

const DASH = [ 3, 3 ], DOTS = [ 2, 3 ];
const larger = reading( '{0} × larger', 0 );

/**
 * A slowed simulation of the moving parts driven by a voltage across the coil: the coil's resistance and inductance with the
 * back voltage Bl u, and the cone as the maker's mass on the suspension's spring and loss, stopped at the ±4 mm limit. The push
 * per ampere follows the plain overhang rule.
 */
class Driver {

	constructor() {

		this.x = 0; // m
		this.u = 0; // m/s
		this.i = 0; // A

	}

	/**
	 * @param {number} dt - s of the driver's own time.
	 * @param {number} volts
	 * @param {number} ohms - All the resistance in the circuit.
	 */
	step( dt, volts, ohms ) {

		const bl = overhang( this.x * 1e3 );
		this.i = ( this.i + dt / LE * ( volts - bl * this.u ) ) / ( 1 + dt * ohms / LE );
		this.u += ( bl * this.i - RMS * this.u - KMS * this.x ) / MMS * dt;
		this.x += this.u * dt;
		const stop = XMECH * 1e-3;
		if ( Math.abs( this.x ) > stop ) {

			this.x = Math.sign( this.x ) * stop;
			if ( this.u * this.x > 0 ) this.u = 0;

		}

	}

	/** Whether everything has stopped changing. */
	still( volts, ohms ) {

		return Math.abs( this.u ) < 2e-6 && Math.abs( this.i - volts / ohms ) < 1e-4;

	}

}

/**
 * Leaves a part of a cut model whole: takes it out of the section and stops it being clipped.
 *
 * @param {Section} section
 * @param {Mesh} mesh
 */
function uncut( section, mesh ) {

	const k = section.entries.findIndex( ( e ) => e.mesh === mesh );
	if ( k < 0 ) return;
	const e = section.entries[ k ];
	section.entries.splice( k, 1 );
	e.cap.removeFromParent();
	for ( const writer of e.writers ) writer.removeFromParent();
	if ( e.contour ) e.contour.removeFromParent();
	mesh.traverse( ( o ) => {

		if ( o.material ) o.material.clippingPlanes = null;

	} );

}

/**
 * The lowest point of a terminal tab, where a lead is clipped on, in the model's coordinates.
 *
 * @param {Mesh} mesh
 * @return {Vector3}
 */
function tabTip( mesh ) {

	mesh.geometry.computeBoundingBox();
	const b = mesh.geometry.boundingBox;
	return new Vector3( ( b.min.x + b.max.x ) / 2, b.min.y + 0.6, ( b.min.z + b.max.z ) / 2 );

}

/**
 * The height to frame so that a ball of `radius` round the middle of the view fits at every angle.
 *
 * @param {{width: number, height: number}} f
 * @param {number} radius
 * @return {number}
 */
function ball( f, radius ) {

	return radius * 1.03 / Math.min( 1, f.width / f.height );

}

/** How many times slower than real life the cone is shown moving. */
const SLOW = 100;

/** The turns per layer that give the maker's force factor in the solved field, found once that field is ready. */
export const COIL = { perLayer: 48, fitted: false };

/** Finds the turns per layer from the solved field, the first time it is ready. */
function fitCoil() {

	if ( COIL.fitted || ! FIELD.get( 0 ) ) return;
	const s = FIELD.get( 0 );
	let best = 48, error = Infinity;
	for ( let n = 30; n <= 70; n ++ ) {

		const e = Math.abs( FIELD.bl( s.section.A, s.section, winding( n ).turns, 0 ) - BL );
		if ( e < error ) {

			error = e;
			best = n;

		}

	}

	COIL.perLayer = best;
	COIL.fitted = true;

}

// --- figures --------------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'push-cell',
		title: 'A cell across the terminals',
		text: 'Clip a 1.5 volt <span class="naz-c1">cell</span> across the speaker\'s two tabs and a steady current of 0.22 amperes flows round the coil, which sits in the magnet\'s field and is pushed out with a <span class="naz-c5">force</span> of 0.94 newtons until the stretched <span class="naz-c2">suspension</span> pulls back as hard, 1.3 millimetres out, and turning the cell round reverses the current and pulls the cone in by as much, shown a hundred times slower than it happens and drawn larger in the corner.',
		controls: [ 'segmented' ],
		build( container, cellEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 0.62, 0 ] } ), w = winding( COIL.perLayer ), speaker = new SpeakerModel(), holder = new Group();
			holder.add( speaker.root );
			holder.rotation.y = - Math.PI / 2;
			s.root.add( holder );

			// one alkaline D cell lying under the speaker between two contact discs, its positive end towards the front
			const cell = cellModel(), cellHolder = new Group(), CELL_AT = new Vector3( - 8, - 86, - 21 ), LIFT = 20, HALF = 30.25;
			cell.root.rotation.x = Math.PI / 2;
			cell.root.position.z = - HALF;
			cellHolder.add( cell.root );
			cellHolder.position.copy( CELL_AT );
			speaker.root.add( cellHolder );

			// the two leads, red from the (+) tab to the front disc and black from the (−) tab to the back one, swinging out past
			// the ends of the cell so that it can be turned round between them
			const lead = ( mesh, end, color ) => {

				const a = tabTip( mesh ), d = [ CELL_AT.x, CELL_AT.y, CELL_AT.z + end * ( HALF + 0.6 ) ];
				const path = sculpt.bezierPath( [ a.x, a.y, a.z ], [ a.x, a.y - 16, a.z ], [ d[ 0 ], d[ 1 ] + 4, d[ 2 ] + end * 18 ], [ d[ 0 ], d[ 1 ], d[ 2 ] + end * 1 ], 40 );
				const tube = part( sculpt.sweep( path, 0.9, { around: 12, startRound: true } ), color, { threshold: 70 } );
				const disc = part( parts.revolve( block( 0, 6, - 0.5, 0.5, 0.2 ), 32 ).rotateX( Math.PI / 2 ).translate( d[ 0 ], d[ 1 ], d[ 2 ] + end * 0.5 ), '#C8B27A' );
				speaker.root.add( tube, disc );

			};

			lead( speaker.meshes.tabPlus, 1, '#B8473C' );
			lead( speaker.meshes.tabMinus, - 1, '#3A3A3C' );
			// the view holds the speaker and the whole circle the cell sweeps as it is lowered and turned round
			const centre = new Vector3( 21, - 38, 0 ), swept = new Vector3( - CELL_AT.z, CELL_AT.y - LIFT, CELL_AT.x );
			const radius = Math.max( keeper( s.root, centre ).radius, swept.distanceTo( centre ) + Math.hypot( HALF, 16.6 ) );
			// cut open once it is measured; the tabs and their strip are left whole, so that both leads have a tab to go to
			speaker.cut( true );
			for ( const name of [ 'strip', 'tabPlus', 'tabMinus' ] ) uncut( speaker.section, speaker.meshes[ name ] );

			const sim = new Driver(), state = { spin: 0, out: 0, volts: 0 }, view = new Projection(), box = { x: 0, y: 0, w: 0, h: 0 };
			const voltsReading = reading( 'cell  {0} V', 2 ), currentReading = reading( 'current  {0} A', 3 ), forceReading = reading( 'push on the coil  {0} N', 2 ), moveReading = reading( 'cone moved  {0} mm', 2 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				simulated: true,
				fixedStep: 1 / 240,
				settled: () => state.volts === CELL_STATES[ fig.params.cell ] && state.spin === ( fig.params.cell === 2 ? 1 : 0 ) && state.out === ( fig.params.cell === 0 ? 1 : 0 ) && sim.still( state.volts, RE + CELL_OHMS ),
				label: 'The loudspeaker cut in half along its axis, with a cell clipped across its tabs pushing the cone out and holding it there',
				params: { cell: 1 },
				step( f, h ) {

					// the cell is lowered out of its contacts, turned round while it is out, and put back; the circuit is closed
					// only while it is home
					const spin = f.params.cell === 2 ? 1 : 0, out = f.params.cell === 0 || state.spin !== spin ? 1 : 0;
					state.out += Math.sign( out - state.out ) * Math.min( Math.abs( out - state.out ), h * 2 );
					if ( state.out === 1 ) state.spin += Math.sign( spin - state.spin ) * Math.min( Math.abs( spin - state.spin ), h * 1.4 );
					state.volts = state.out === 0 ? ( state.spin === 1 ? - CELL_VOLTS : CELL_VOLTS ) : 0;
					for ( let k = 0; k < 4; k ++ ) sim.step( h / SLOW / 4, state.volts, RE + CELL_OHMS );

				},
				draw( f, ctx ) {

					cellHolder.rotation.x = - smoothstep( 0, 1, state.spin ) * Math.PI;
					cellHolder.position.y = CELL_AT.y - LIFT * smoothstep( 0, 1, state.out );
					speaker.move( sim.x * 1e3 );
					s.frame( f, ball( f, radius ), centre );
					speaker.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, speaker.root, s.camera );

					const x = sim.x * 1e3, push = overhang( x ) * sim.i, pull = KMS * sim.x;
					note( ctx, 0, voltsReading( state.volts ), P.c1 );
					note( ctx, 1, currentReading( sim.i ), P.c1 );
					note( ctx, 2, forceReading( push ), P.c5 );
					note( ctx, 3, moveReading( x ), P.text );
					// the gap drawn large in the bottom right corner
					box.w = Math.min( f.width * ( narrow() ? 0.52 : 0.36 ), 260 );
					box.h = box.w * 0.62;
					box.x = f.width - box.w - 8;
					box.y = f.height - box.h - 8;
					gapInset( ctx, box, x, w, push, - pull, box.w / 15 / view.scale );

				}
			} );
			fig.segmented( cellEl, 'cell', [ 'No cell', 'Cell', 'Cell turned round' ], { label: 'The cell across the tabs' } );
			return fig;

		}
	},
	{
		id: 'push-volts',
		title: 'Push against spring',
		text: 'Turn the <span class="naz-c1">voltage</span> up and the <span class="naz-c5">push</span> on the coil, Bl times the current, grows with it, and the cone settles where the <span class="naz-c2">suspension</span>, a spring of 736 newtons per metre, pulls back as hard, in proportion up to 2 millimetres either way, beyond which the ends of the coil leave the gap and the push per ampere falls by the simple count of the turns left in it, until at about 9 volts the cone rests on its stop at 4 millimetres.',
		controls: [ 'slider' ],
		build( container, voltsEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 0.62, 0 ] } ), speaker = new SpeakerModel(), holder = new Group();
			holder.add( speaker.root );
			holder.rotation.y = - Math.PI / 2;
			s.root.add( holder );
			const centre = new Vector3( 11, 0, 0 ), radius = keeper( s.root, centre ).radius;
			speaker.cut( true );
			const middle = ( MODEL_GAP.back + MODEL_GAP.front ) / 2;
			const sim = new Driver(), view = new Projection(), out = areas(), sub = { width: 0, height: 0 }, room = { x: 0, y: 0, w: 0, h: 0 };
			const graph = new Graph( { x: [ - 6, 6 ], y: [ - 7, 7 ], across: 'cone out, millimetres', up: 'force, newtons', xs: [ - 4, - 2, 0, 2, 4 ], ys: [ - 6, - 3, 0, 3, 6 ], xText: ( v ) => String( v ).replace( '-', '−' ), yText: ( v ) => String( v ).replace( '-', '−' ) } );
			const voltsReading = reading( 'voltage  {0} V', 1 ), currentReading = reading( 'current  {0} A', 2 ), forceReading = reading( 'push  {0} N', 2 ), pullReading = reading( 'spring  {0} N', 2 ), moveReading = reading( 'cone out  {0} mm', 2 );
			const spring = ( v ) => KMS * v * 1e-3, before = { from: - 6, to: - XMECH, width: 1.6, dash: [ 4, 4 ] }, after = { from: XMECH, to: 6, width: 1.6, dash: [ 4, 4 ] }, within = { from: - XMECH, to: XMECH, width: 2.5 }, thin = { width: 2.2 }, linear = faded( P.c2, 0.12 ), stopped = faded( P.ink, 0.5 );
			let I = 0;
			const coilForce = ( v ) => overhang( v ) * I;
			const fig = new Figure( container, {
				aspect: wide( 2.0, 0.62 ),
				control: s.control,
				simulated: true,
				fixedStep: 1 / 240,
				settled: () => sim.still( fig.params.volts, RE ),
				label: 'The loudspeaker cut through its axis beside a graph of the push on the coil and the pull of the suspension against how far the cone is out',
				params: { volts: 1.5 },
				step( f, h ) {

					for ( let k = 0; k < 4; k ++ ) sim.step( h / SLOW / 4, f.params.volts, RE );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( out, f, 0.5, 0.5 );
					const x = sim.x * 1e3;
					speaker.move( x );
					sub.width = a.w;
					sub.height = a.h;
					s.frame( sub, ball( sub, radius ), centre );
					speaker.update();
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					view.set( sub, speaker.root, s.camera );
					I = sim.i;
					note( ctx, 0, voltsReading( f.params.volts ), P.c1 );
					note( ctx, 1, currentReading( sim.i ), P.c1 );
					note( ctx, 2, moveReading( x ), P.text );

					// the push on the coil drawn along the axis at the coil, and the suspension's pull at the spider, on the cut face
					const cx = view.x( 0, 10, middle + x ) + a.x, cy = view.y( 0, 10, middle + x ) + a.y, ax = view.x( 0, 10, middle + x + 1 ) + a.x - cx, ay = view.y( 0, 10, middle + x + 1 ) + a.y - cy;
					const k = 9, push = overhang( x ) * sim.i, pull = - KMS * sim.x;
					forceArrow( ctx, cx, cy, cx + ax * push * k, cy + ay * push * k, tone( P.c5 ), 0.8 );
					const sx = view.x( 0, 20, STATIONS.spider + x * 0.5 ) + a.x, sy = view.y( 0, 20, STATIONS.spider + x * 0.5 ) + a.y;
					forceArrow( ctx, sx, sy, sx + ax * pull * k, sy + ay * pull * k, tone( P.c2 ), 0.8 );

					// the graph: the spring's pull, the coil's push at this current, and where they meet
					room.x = b.x;
					room.y = b.y;
					room.w = b.w - 4;
					room.h = b.h - 8;
					graph.frame( ctx, room );
					const top = graph.box.y, low = graph.box.y + graph.box.h;
					ctx.fillStyle = linear;
					ctx.fillRect( graph.px( - XMAX ), top, graph.px( XMAX ) - graph.px( - XMAX ), low - top );
					for ( const e of STOPS ) line( ctx, graph.px( e ), top, graph.px( e ), low, stopped, 1.4, DOTS );
					graph.curve( ctx, spring, P.c2, thin );
					graph.curve( ctx, coilForce, P.c5, within );
					graph.curve( ctx, coilForce, P.c5, before );
					graph.curve( ctx, coilForce, P.c5, after );
					graph.point( ctx, x, push, P.ink );
					const size = labelSize( 13 );
					write( ctx, 'linear range', graph.px( 0 ), top + size * 0.8, P.c2, size );
					write( ctx, 'stop', graph.px( XMECH ) + 3, low - size * 0.8, P.muted, size, 'left' );
					write( ctx, 'stop', graph.px( - XMECH ) - 3, low - size * 0.8, P.muted, size, 'right' );
					const rows = room.y + labelSize( 14 ) * 0.5;
					write( ctx, forceReading( push ), b.x + b.w - 8, rows, P.c5, labelSize( 14 ), 'right' );
					write( ctx, pullReading( KMS * sim.x ), b.x + b.w - 8, rows + labelSize( 14 ) * 1.4, P.c2, labelSize( 14 ), 'right' );

				}
			} );
			fig.slider( voltsEl, 'volts', { label: 'Steady voltage across the tabs', map: ( v ) => Math.round( ( - 10 + 20 * v ) * 10 ) / 10, unmap: ( V ) => ( V + 10 ) / 20, color: P.c1, format: ( v ) => `${ ( Math.round( ( - 10 + 20 * v ) * 10 ) / 10 ).toFixed( 1 ).replace( '-', '−' ) } volts` } );
			return fig;

		}
	},
	{
		id: 'push-magnet',
		title: 'The ring and its steel',
		text: 'On its own the ferrite <span class="naz-c4">ring</span>, magnetised along its axis, sends its <span class="naz-c3">field lines</span> out of its front face and round through the air into its back, but set it between the steel plates and pole, which carry a field about a thousand times more easily than air, and the lines are led through the steel to the narrow gap between the front plate and the pole, where, worked out here with the steel taken as never saturating and the ring\'s bore and the pole assumed, the field is the maker\'s 1 tesla and the flux 250 microwebers, as the field times the gap\'s side, π × 20 × 4 square millimetres, checks, though that is only about a third of the ring\'s flux and the rest leaks round the outside of the plates.',
		controls: [ 'segmented' ],
		build( container, steelEl ) {

			const P = palette(), s = stage( { euler: [ 0.16, 0.55, 0 ] } ), model = new Group(), m = motorMeshes();
			model.add( ...m.all );
			const holder = lying( model );
			s.root.add( holder );
			const centre = new Vector3( 43, 0, 0 ), radius = Math.max( cutKeeper( s.root, centre, 0 ).radius, 44 ), section = new Section( model );
			cutMotor( section, m );
			const lines = motorLines( 40000 );
			model.add( lines );
			const view = new Projection();
			let mixed = null;
			const state = { t: 1, drawn: - 1, gap: 0, flux: 0, shown: 0 };
			const gapReading = reading( 'field in the gap  {0} T', 2 ), fluxReading = reading( 'flux across the gap  {0} µWb', 0 );
			const checkReading = reading( 'check  {0} T × π × 20 mm × 4 mm = {1} µWb', 2, 0 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				simulated: true,
				settled: () => FIELD.get( 1 ) !== null && state.shown >= 1 && state.t === fig.params.steel,
				label: 'The ferrite ring of the loudspeaker cut through its axis with its field lines, alone and then with the steel plates and pole that gather them into the gap',
				params: { steel: 1 },
				update( f, dt ) {

					if ( ! FIELD.work( 8, 2 ) ) return;
					state.shown = Math.min( 1, state.shown + dt * 2 );
					state.t += Math.sign( f.params.steel - state.t ) * Math.min( Math.abs( f.params.steel - state.t ), dt * 0.9 );

				},
				draw( f, ctx ) {

					// the steel comes in from either side, and the field follows it in as it arrives
					const t = smoothstep( 0, 1, state.t ), away = ( 1 - t ) * 70;
					m.pole.position.y = - away;
					m.plate.position.y = away;
					m.pole.visible = m.plate.visible = t > 0.001;
					const whole = FIELD.get( 0 ), alone = FIELD.get( 1 );
					if ( whole && alone ) {

						const k = smoothstep( 0.55, 1, t );
						if ( state.drawn !== k ) {

							state.drawn = k;
							if ( mixed === null ) mixed = new Float64Array( whole.section.A.length );
							const A = whole.section.A, B = alone.section.A;
							for ( let i = 0; i < mixed.length; i ++ ) mixed[ i ] = k * A[ i ] + ( 1 - k ) * B[ i ];
							drawLines( whole.section, mixed, lines, 6, 44, 2 );
							state.gap = FIELD.gap( mixed, whole.section );
							state.flux = FIELD.flux( mixed, whole.section );

						}

					}

					lines.fadeTo( smoothstep( 0, 1, state.shown ) );
					s.frame( f, ball( f, radius ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, model, s.camera );
					if ( ! whole || ! alone ) {

						note( ctx, 0, 'working out the field', P.muted );
						return;

					}

					const size = labelSize( 16 ), nx = view.x( 31, Y2 - 0.9, 0 ), ny = view.y( 31, Y2 - 0.9, 0 );
					write( ctx, 'N', nx, ny, P.c5, size );
					write( ctx, 'S', view.x( 31, Y1 + 0.9, 0 ), view.y( 31, Y1 + 0.9, 0 ), P.muted, size );
					note( ctx, 0, gapReading( state.gap ), P.c3, state.shown );
					note( ctx, 1, fluxReading( state.flux ), P.c3, state.shown );
					write( ctx, checkReading( state.gap, state.gap * Math.PI * 20 * 4 ), 12, f.height - labelSize( 15 ) * 1.1, P.muted, labelSize( 15 ), 'left', state.shown * smoothstep( 0.8, 1, t ) );
					// the gap itself, marked where the section cuts it
					const gx = view.x( 10, GAP, 0 ), gy = view.y( 10, GAP, 0 );
					circle( ctx, gx, gy, 3, null, P.ink, 1.4 );

				}
			} );
			fig.segmented( steelEl, 'steel', [ 'Ring alone', 'With plates and pole' ], { label: 'What the ring is fitted with' } );
			return fig;

		}
	},
	{
		id: 'push-plate',
		title: 'Taking the front plate away',
		text: 'Lift the front <span class="naz-c4">plate</span> off the ring and the lines lose their short path through steel, so they spread back into the air and the <span class="naz-c3">field</span> where the gap was falls from 1 tesla to about half of it with the plate 3 millimetres off and to about a quarter at 6, which is why the plate sits on the ring and fits close round the pole.',
		controls: [ 'slider' ],
		build( container, liftEl ) {

			const P = palette(), s = stage( { euler: [ 0.16, 0.55, 0 ] } ), model = new Group(), m = motorMeshes();
			model.add( ...m.all );
			const holder = lying( model );
			s.root.add( holder );
			const centre = new Vector3( 38, 0, 0 );
			m.plate.position.y = LIFTS[ LIFTS.length - 1 ];
			const radius = Math.max( cutKeeper( s.root, centre, 0 ).radius, 48 );
			m.plate.position.y = 0;
			const section = new Section( model );
			cutMotor( section, m );
			section.entries.find( ( e ) => e.mesh === m.plate ).cap.material.uniforms.contrast.value = 0.3;
			const lines = motorLines( 40000 );
			model.add( lines );
			const view = new Projection(), state = { drawn: - 1, gap: 0, shown: 0, ready: false };
			let mixed = null;
			const index = ( lift ) => lift === 0 ? 0 : 1 + LIFTS.indexOf( lift );
			const gapReading = reading( 'field where the gap was  {0} T', 2 ), liftReading = reading( 'plate lifted  {0} mm', 1 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				simulated: true,
				settled: () => state.ready && state.shown >= 1,
				label: 'The magnet of the loudspeaker cut through its axis with its front plate lifted off, and its field lines spreading out of the gap',
				params: { lift: 0 },
				update( f, dt ) {

					state.ready = FIELD.work( 8, FIELD.states ? FIELD.states.length : 99 );
					if ( FIELD.get( 0 ) ) state.shown = Math.min( 1, state.shown + dt * 2 );

				},
				draw( f, ctx ) {

					const lift = f.params.lift;
					m.plate.position.y = lift;
					// the two solved heights either side of this one, blended
					let j = 0;
					while ( j < LIFTS.length - 2 && LIFTS[ j + 1 ] < lift ) j ++;
					const a = FIELD.get( index( LIFTS[ j ] ) ), b = FIELD.get( index( LIFTS[ j + 1 ] ) ), u = Math.min( 1, ( lift - LIFTS[ j ] ) / ( LIFTS[ j + 1 ] - LIFTS[ j ] ) );
					if ( a && b ) {

						const key = lift;
						if ( state.drawn !== key ) {

							state.drawn = key;
							if ( mixed === null ) mixed = new Float64Array( a.section.A.length );
							const A = a.section.A, B = b.section.A;
							for ( let i = 0; i < mixed.length; i ++ ) mixed[ i ] = ( 1 - u ) * A[ i ] + u * B[ i ];
							drawLines( a.section, mixed, lines, 6, 46, 6 );
							state.gap = FIELD.gap( mixed, a.section );

						}

					}

					lines.fadeTo( a && b ? smoothstep( 0, 1, state.shown ) : 0 );
					s.frame( f, ball( f, radius ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, model, s.camera );
					note( ctx, 0, liftReading( lift ), P.c4 );
					if ( ! a || ! b ) {

						note( ctx, 1, 'working out the field', P.muted );
						return;

					}

					note( ctx, 1, gapReading( state.gap ), P.c3, state.shown );
					const gx = view.x( 10, GAP, 0 ), gy = view.y( 10, GAP, 0 );
					circle( ctx, gx, gy, 3, null, P.ink, 1.4 );

				}
			} );
			fig.slider( liftEl, 'lift', { label: 'How far the front plate is lifted', value: 0, map: ( v ) => Math.round( v * 140 ) / 10, unmap: ( l ) => l / 14, color: P.c4, format: ( v ) => `${ ( Math.round( v * 140 ) / 10 ).toFixed( 1 ) } millimetres` } );
			return fig;

		}
	},
	{
		id: 'push-turn',
		title: 'One turn in the gap',
		text: 'A single <span class="naz-c1">turn</span> of the coil\'s wire lying in the gap runs everywhere square to the <span class="naz-c3">field</span>, which crosses the gap straight from the plate to the pole, so the <span class="naz-c5">push</span> on every piece of it points the same way along the axis and the pieces add up to the field times the turn\'s 63 millimetres of wire times the current, 0.063 newtons for each ampere, about a seventieth of what the whole coil gives.',
		controls: [ 'slider' ],
		build( container, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, 0.7, 0 ] } ), model = new Group(), m = motorMeshes(), R = ( S.pole + S.hole ) / 2;
			const ring = part( parts.revolve( block( R - 0.12, R + 0.12, GAP - 0.12, GAP + 0.12 ), 160 ), COPPER, { threshold: 89 } );
			model.add( ...m.all, ring );
			const holder = lying( model );
			s.root.add( holder );
			const centre = new Vector3( 43, 0, 0 ), radius = Math.max( cutKeeper( s.root, centre, 0 ).radius, 44 ), section = new Section( model );
			cutMotor( section, m );
			section.add( ring, { spacing: 0.05, outline: false } );
			const lines = motorLines( 30000 );
			model.add( lines );
			const view = new Projection(), state = { drawn: false, b: 1, shown: 0 }, push = tone( P.c5 ), arrows = 9;
			const currentReading = reading( 'current  {0} A', 2 ), forceReading = reading( 'F = {0} T × 63.2 mm × {1} A = {2} N', 2, 2, 3 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				simulated: true,
				settled: () => state.drawn && state.shown >= 1,
				label: 'One turn of wire in the gap of the loudspeaker\'s magnet, with the pushes on it all pointing along the axis',
				params: { current: 1 },
				update( f, dt ) {

					if ( FIELD.work( 8, 1 ) ) state.shown = Math.min( 1, state.shown + dt * 2 );

				},
				draw( f, ctx ) {

					const whole = FIELD.get( 0 );
					if ( whole && ! state.drawn ) {

						state.drawn = true;
						drawLines( whole.section, whole.section.A, lines, 6, 44, 2 );
						state.b = FIELD.gap( whole.section.A, whole.section );

					}

					lines.fadeTo( 0.55 * smoothstep( 0, 1, state.shown ) );
					s.frame( f, ball( f, radius ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, model, s.camera );
					const I = f.params.current, F = state.b * TAU * R * 1e-3 * I;

					// the turn, its current running round it, and the push on pieces of it round the half that is left
					const ux = view.x( 0, GAP + 1, 0 ) - view.x( 0, GAP, 0 ), uy = view.y( 0, GAP + 1, 0 ) - view.y( 0, GAP, 0 ), len = 24 * I / view.scale;
					ctx.beginPath();
					for ( let k = 0; k <= 48; k ++ ) {

						const a = Math.PI / 2 + Math.PI * k / 48, x = R * Math.sin( a ), z = R * Math.cos( a );
						if ( k === 0 ) ctx.moveTo( view.x( x, GAP, z ), view.y( x, GAP, z ) );
						else ctx.lineTo( view.x( x, GAP, z ), view.y( x, GAP, z ) );

					}

					ctx.lineWidth = 3;
					ctx.strokeStyle = P.c1;
					ctx.stroke();
					for ( let k = 0; k <= arrows; k ++ ) {

						const a = Math.PI / 2 + Math.PI * k / arrows, x = R * Math.sin( a ), z = R * Math.cos( a );
						const px = view.x( x, GAP, z ), py = view.y( x, GAP, z );
						forceArrow( ctx, px, py, px + ux * len, py + uy * len, push, 0.62 );
						if ( k < arrows && I !== 0 ) {

							const b = a + Math.PI / arrows * 0.5 * Math.sign( I ), c = b + 0.12 * Math.sign( I );
							chevron( ctx, view.x( R * Math.sin( b ), GAP, R * Math.cos( b ) ), view.y( R * Math.sin( b ), GAP, R * Math.cos( b ) ), view.x( R * Math.sin( c ), GAP, R * Math.cos( c ) ), view.y( R * Math.sin( c ), GAP, R * Math.cos( c ) ), P.c1, 5, 1 );

						}

					}

					// across the gap where the section cuts it: the field from the plate to the pole
					for ( const side of SIDES ) {

						const x0 = view.x( side * ( S.hole + 2.5 ), GAP, 0 ), y0 = view.y( side * ( S.hole + 2.5 ), GAP, 0 );
						const x1 = view.x( side * ( S.pole - 0.6 ), GAP, 0 ), y1 = view.y( side * ( S.pole - 0.6 ), GAP, 0 );
						vectorArrow( ctx, x0, y0, x1, y1, P.c3, 3.4, null, state.shown );

					}

					note( ctx, 0, currentReading( I ), P.c1 );
					note( ctx, 1, forceReading( state.b, Math.abs( I ), Math.abs( F ) ), P.c5, state.shown );

				}
			} );
			fig.slider( currentEl, 'current', { label: 'Current in the turn', map: ( v ) => Math.round( ( - 1.5 + 3 * v ) * 100 ) / 100, unmap: ( I ) => ( I + 1.5 ) / 3, color: P.c1, format: ( v ) => `${ ( Math.round( ( - 1.5 + 3 * v ) * 100 ) / 100 ).toFixed( 2 ).replace( '-', '−' ) } amperes` } );
			return fig;

		}
	},
	{
		id: 'push-winding',
		title: 'The whole winding, and where it runs out',
		text: 'The whole winding, two layers of fine wire whose number of turns the maker does not publish and which is found here as the count that gives the maker\'s Bl of 4.29 in the solved field, is twice as tall as the 4 millimetre plate, so as the cone moves the <span class="naz-c0">turns inside the plate</span> change but their number stays the same until an end of the winding reaches the edge of the plate 2 millimetres out, and the <span class="naz-c5">push per ampere</span>, the solved field summed over every turn, which also counts the field that bulges out beyond the plate, sags a little before that and falls to about half at the stop.',
		controls: [ 'slider' ],
		build( container, xEl ) {

			const P = palette(), s = stage( { euler: [ 0.2, 0.55, 0 ] } ), model = new Group(), m = motorMeshes();
			model.add( ...m.all );
			const holder = lying( model );
			s.root.add( holder );
			const centre = new Vector3( 43, 0, 0 ), radius = Math.max( cutKeeper( s.root, centre, 0 ).radius, 44 ), section = new Section( model );
			cutMotor( section, m );
			const lines = motorLines( 30000 );
			model.add( lines );
			const coil = { moving: null, w: null, table: new Float32Array( 121 ), shades: [] };
			for ( let i = 0; i < 16; i ++ ) coil.shades.push( mix( COPPER, P.c0, i / 15 ) );
			const view = new Projection(), out = areas(), sub = { width: 0, height: 0 }, room = { x: 0, y: 0, w: 0, h: 0 }, state = { shown: 0 };
			const graph = new Graph( { x: [ - 6, 6 ], y: [ 0, 5 ], across: 'cone out, millimetres', up: 'Bl, newtons per ampere', xs: [ - 4, - 2, 0, 2, 4 ], ys: [ 0, 1, 2, 3, 4, 5 ], xText: ( v ) => String( v ).replace( '-', '−' ) } );
			const blAt = ( v ) => {

				const t = Math.max( 0, Math.min( 119.999, ( v + 6 ) * 10 ) ), i = Math.floor( t );
				return coil.table[ i ] + ( coil.table[ i + 1 ] - coil.table[ i ] ) * ( t - i );

			};

			const dashed = { width: 1.5, dash: [ 4, 4 ] }, solid = { width: 2.5 }, box = { x: 0, y: 0, w: 0, h: 0 };
			const blReading = reading( 'Bl  {0} T m', 2 ), inReading = reading( '{0} of {1} turns inside the plate', 0, 0 ), turnsReading = reading( '{0} turns of wire, an estimate', 0 );

			/** Builds the winding once the field is known, since its number of turns is found from it. */
			function build() {

				fitCoil();
				coil.w = winding( COIL.perLayer );
				coil.moving = movingMeshes( coil.w );
				for ( const mesh of [ coil.moving.cone, coil.moving.cap ] ) coil.moving.group.remove( mesh );
				model.add( coil.moving.group );
				for ( const col of coil.moving.columns ) section.add( col, { angle: 45, spacing: 0.15, outline: false } );
				section.add( coil.moving.former, { angle: 45, spacing: 0.3 } ).add( coil.moving.collar, { angle: - 45, spacing: 0.3 } );
				const whole = FIELD.get( 0 );
				for ( let i = 0; i <= 120; i ++ ) coil.table[ i ] = FIELD.bl( whole.section.A, whole.section, coil.w.turns, - 6 + i * 0.1 );
				drawLines( whole.section, whole.section.A, lines, 6, 44, 2 );

			}

			const fig = new Figure( container, {
				aspect: wide( 2.0, 0.62 ),
				control: s.control,
				simulated: true,
				settled: () => coil.moving !== null && state.shown >= 1,
				label: 'The coil in the gap of the loudspeaker\'s magnet cut through its axis, its turns inside the front plate coloured, beside a graph of the push per ampere against the cone\'s position',
				params: { x: 0 },
				update( f, dt ) {

					if ( ! FIELD.work( 8, 1 ) ) return;
					if ( coil.moving === null ) build();
					state.shown = Math.min( 1, state.shown + dt * 2 );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( out, f, 0.5, 0.5 ), x = f.params.x;
					let inside = 0;
					if ( coil.moving ) {

						coil.moving.group.position.y = x;
						const cols = coil.moving.columns, d = coil.w.d;
						for ( let k = 0; k < cols.length; k ++ ) {

							// how much of this column lies between the faces of the plate
							const y0 = GAP - S.coil.height / 2 + k * d + x, share = Math.max( 0, Math.min( y0 + d, Y3 ) - Math.max( y0, Y2 ) ) / d;
							recolor( cols[ k ], coil.shades[ Math.round( share * 15 ) ] );
							inside += share;

						}

					}

					lines.fadeTo( 0.5 * smoothstep( 0, 1, state.shown ) );
					sub.width = a.w;
					sub.height = a.h;
					s.frame( sub, ball( sub, radius ), centre );
					section.update();
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					view.set( sub, model, s.camera );
					if ( ! coil.moving ) {

						note( ctx, 0, 'working out the field', P.muted );
						return;

					}

					const total = coil.w.turns.length, perColumn = total / coil.moving.columns.length;
					note( ctx, 0, inReading( Math.round( inside * perColumn ), total ), P.c0 );
					note( ctx, 1, blReading( blAt( x ) ), P.c5 );
					note( ctx, 2, turnsReading( total ), P.muted );
					// the gap drawn large in the lower corner of the view, with the turns inside the plate coloured
					box.w = Math.min( a.w * ( narrow() ? 0.5 : 0.62 ), 250 );
					box.h = box.w * 0.62;
					box.x = a.x + 8;
					box.y = a.y + a.h - box.h - 8;
					gapInset( ctx, box, x, coil.w, null, 0, box.w / 15 / view.scale, true );

					room.x = b.x;
					room.y = b.y;
					room.w = b.w - 4;
					room.h = b.h - 8;
					graph.frame( ctx, room, 1 );
					const top = graph.box.y, low = graph.box.y + graph.box.h, size = labelSize( 13 );
					ctx.fillStyle = faded( P.c2, 0.12 );
					ctx.fillRect( graph.px( - XMAX ), top, graph.px( XMAX ) - graph.px( - XMAX ), low - top );
					for ( const e of STOPS ) line( ctx, graph.px( e ), top, graph.px( e ), low, faded( P.ink, 0.5 ), 1.4, DOTS );
					graph.curve( ctx, overhang, P.muted, dashed );
					graph.curve( ctx, blAt, P.c5, solid );
					graph.point( ctx, x, blAt( x ), P.c5 );
					write( ctx, 'linear range', graph.px( 0 ), low - size * 0.9, P.c2, size );
					write( ctx, 'stop', graph.px( XMECH ) + 3, top + size * 0.8, P.muted, size, 'left' );
					// what the two curves are
					const ly = room.y + size * 0.8, right = graph.box.x + graph.box.w;
					write( ctx, 'turns in the plate counted', right, ly, P.muted, size, 'right' );
					ctx.font = font( size );
					const lx = right - ctx.measureText( 'turns in the plate counted' ).width - 10;
					line( ctx, lx - 22, ly, lx, ly, P.muted, 1.5, DASH );
					write( ctx, 'solved field', lx - 30, ly, P.c5, size, 'right' );

				}
			} );
			fig.slider( xEl, 'x', { label: 'How far the cone is out', value: 0.5, map: ( v ) => Math.round( ( - 4 + 8 * v ) * 20 ) / 20, unmap: ( x ) => ( x + 4 ) / 8, color: P.text, format: ( v ) => `${ ( Math.round( ( - 4 + 8 * v ) * 20 ) / 20 ).toFixed( 2 ).replace( '-', '−' ) } millimetres` } );
			return fig;

		}
	}
];
