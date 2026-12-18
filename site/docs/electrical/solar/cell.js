// Inside a cell: one of the panel's sixty cells cut open from its face down to its coatings, light of each colour absorbed at its
// own depth in the silicon, the junction whose field sorts the charges the light frees, and where the energy of the light goes.
// The panel's maker publishes nothing about the inside of its cells, so the cell is a documented industrial five-busbar PERC cell
// that stands in for it, and every size that is not published is named as assumed where it is used.
import { BufferGeometry, DoubleSide, Euler, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, Path, Quaternion, Shape, ShapeGeometry, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, circle, circuit, faded, inkedMesh, labelSize, line, mix, palette, reading, seededRandom, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Charges } from 'naz.js/explain/sim';
import { stage } from '../../common.js';
import { columns, shape } from '../../computers/microcontrollers/shared.js';

// --- the cell, from the fact sheet ------------------------------------------------------------------------

/** Sizes of the cell in millimetres, with the kind of each fact. */
export const CELL = {
	side: 156.75, // the M2 wafer, assumed: the maker says only "6 inch"
	radius: 105, // half the 210 mm circle that cuts the corners, assumed with the M2 size
	wafer: 0.18, // assumed, a typical mono wafer of the time
	busbars: 5, // exact
	busbarWidth: 0.5, // exact for the documented cell
	busbarPitch: 31.35, // derived, 156.75 / 5, the layout assumed symmetric
	fingerWidth: 0.046, // exact for the documented cell (stencil print)
	fingerPitch: 1.5, // assumed, about 100 fingers
	metal: 0.02, // height of the printed silver, assumed
	margin: 1, // fingers and busbars stop this far from the edge, assumed
	aluminium: 0.02, // thickness of the rear aluminium, assumed
	coating: 75e-6, // silicon nitride, assumed at the quarter-wave value
	emitter: 0.4e-3, // assumed within the published "under 1 µm"
	depletion: 0.45e-3, // derived, 0.4 to 0.5 µm
	alox: 10e-6, // rear aluminium oxide, assumed
	rearNitride: 100e-6, // rear silicon nitride, assumed
	opening: 0.04 // width of a rear laser opening, assumed
};

/** The single-diode model of one cell, the curve-fit set divided by sixty: per cell a 0.02632 V, Rs 4.95 mΩ, Rsh 17.4 Ω. */
const DIODE = { light: 9.834, saturation: 1.198e-10, a: 0.02632, series: 4.95e-3, shunt: 17.4 };
const VBI = 0.93; // built-in voltage, derived
const FIELD = 4e4; // peak field at the junction with no bias, V/cm, derived
const GAP = 1.12; // band gap of silicon, eV, exact
const HC = 1239.84; // eV nm, so that a photon of λ nm carries HC / λ eV
const VOC = 0.662, VMP = 0.542; // per cell, derived from the module's 39.7 V and 32.5 V
const SHADE = 0.04; // front metal shading of the documented cell, exact
const CHARGE = 1.602176634e-19;

/** Absorption depth of light in silicon, 1/α, at 300 K, exact. */
const ABSORB = { nm: [ 400, 500, 600, 700, 800, 900, 1000, 1100 ], um: [ 0.105, 0.9, 2.42, 5.26, 11.8, 32.7, 156, 2860 ] };

/**
 * Absorption depth at a wavelength, joining the table's points straight on a scale of tens, and without end below the band gap.
 *
 * @param {number} nm
 * @return {number} µm.
 */
function absorptionDepth( nm ) {

	if ( HC / nm < GAP ) return Infinity;
	const t = ABSORB.nm, d = ABSORB.um, n = t.length;
	let i = 0;
	if ( nm >= t[ n - 1 ] ) i = n - 2;
	else while ( i < n - 2 && nm > t[ i + 1 ] ) i ++;
	const u = ( nm - t[ i ] ) / ( t[ i + 1 ] - t[ i ] );
	return Math.exp( Math.log( d[ i ] ) + ( Math.log( d[ i + 1 ] ) - Math.log( d[ i ] ) ) * u );

}

/**
 * The fraction of light of a wavelength absorbed in one pass through the wafer.
 *
 * @param {number} nm
 * @return {number}
 */
const absorbedFraction = ( nm ) => 1 - Math.exp( - CELL.wafer * 1000 / absorptionDepth( nm ) );

/**
 * A colour that stands for light of a wavelength on paper: the hues of the rainbow, darkened so that yellow still reads, and
 * a dull red for infrared, which the eye cannot see.
 *
 * @param {number} nm
 * @return {string}
 */
function spectral( nm ) {

	let r = 0, g = 0, b = 0;
	if ( nm < 440 ) {

		r = ( 440 - nm ) / 60; b = 1;

	} else if ( nm < 490 ) {

		g = ( nm - 440 ) / 50; b = 1;

	} else if ( nm < 510 ) {

		g = 1; b = ( 510 - nm ) / 20;

	} else if ( nm < 580 ) {

		r = ( nm - 510 ) / 70; g = 1;

	} else if ( nm < 645 ) {

		r = 1; g = ( 645 - nm ) / 65;

	} else r = 1;

	const dim = nm < 420 ? 0.6 + 0.4 * ( nm - 380 ) / 40 : nm > 690 ? Math.max( 0.45, 1 - ( nm - 690 ) / 80 ) : 1;
	const k = 0.82 * dim; // darker than the light itself, so that it reads on paper
	const hex = ( v ) => Math.round( 255 * Math.min( 1, v * k ) ).toString( 16 ).padStart( 2, '0' );
	const c = `#${ hex( r ) }${ hex( g ) }${ hex( b ) }`;
	return nm > 720 ? mix( c, '#5A4A4A', Math.min( 1, ( nm - 720 ) / 120 ) ) : c;

}

/** Colours of light every 5 nm from 380 to 1200 nm, made once. */
const SPECTRUM = Array.from( { length: 165 }, ( _, i ) => spectral( 380 + 5 * i ) );
const lightColor = ( nm ) => SPECTRUM[ Math.max( 0, Math.min( 164, Math.round( ( nm - 380 ) / 5 ) ) ) ];

/**
 * The current and voltage of one cell, from the single-diode model with the shunt resistance falling as the light grows, solved
 * by halving the interval.
 *
 * @param {number} sun - Light as a fraction of 1000 W/m².
 * @param {boolean} joined - Its two sides joined by a wire, or left open.
 * @param {{volts: number, amps: number, junction: number}} out
 * @return {Object} out
 */
function cellState( sun, joined, out ) {

	const { light, saturation, a, series } = DIODE, shunt = DIODE.shunt / Math.max( 1e-3, sun ), IL = light * sun;
	if ( joined ) {

		let lo = 0, hi = IL + 1;
		for ( let k = 0; k < 60; k ++ ) {

			const I = ( lo + hi ) / 2, v = I * series;
			if ( IL - saturation * Math.expm1( v / a ) - v / shunt - I > 0 ) lo = I; else hi = I;

		}

		out.amps = lo;
		out.volts = 0;
		out.junction = lo * series;

	} else {

		let lo = 0, hi = 0.9;
		for ( let k = 0; k < 60; k ++ ) {

			const v = ( lo + hi ) / 2;
			if ( IL - saturation * Math.expm1( v / a ) - v / shunt > 0 ) lo = v; else hi = v;

		}

		out.amps = 0;
		out.volts = out.junction = lo;

	}

	return out;

}

// --- building the cell ----------------------------------------------------------------------------------

/**
 * The outline of the cell seen from the front, a square whose corners are cut by a circle, drawn in the XY plane with Y standing
 * for −Z of the cell, with an optional rectangular window cut through it.
 *
 * @param {Array<number>} [window] - [ x0, x1, z0, z1 ] of the window, mm.
 * @return {Shape}
 */
function cellOutline( window ) {

	const h = CELL.side / 2, R = CELL.radius, e = Math.sqrt( R * R - h * h ), s = new Shape();
	s.moveTo( - e, - h );
	s.lineTo( e, - h );
	s.absarc( 0, 0, R, Math.atan2( - h, e ), Math.atan2( - e, h ), false );
	s.lineTo( h, e );
	s.absarc( 0, 0, R, Math.atan2( e, h ), Math.atan2( h, e ), false );
	s.lineTo( - e, h );
	s.absarc( 0, 0, R, Math.atan2( h, - e ), Math.atan2( e, - h ), false );
	s.lineTo( - h, - e );
	s.absarc( 0, 0, R, Math.atan2( - e, - h ), Math.atan2( - h, - e ) + 2 * Math.PI, false );
	if ( window ) {

		const [ x0, x1, z0, z1 ] = window, hole = new Path();
		hole.moveTo( x0, - z1 );
		hole.lineTo( x0, - z0 );
		hole.lineTo( x1, - z0 );
		hole.lineTo( x1, - z1 );
		hole.closePath();
		s.holes.push( hole );

	}

	return s;

}

/**
 * A slab of the cell's outline between two heights, lying in the XZ plane, its faces in two groups: the front and back first and
 * the edges second.
 *
 * @param {Shape} outline
 * @param {number} y0
 * @param {number} y1
 * @return {BufferGeometry}
 */
function slab( outline, y0, y1 ) {

	const g = new ExtrudeGeometry( outline, { depth: y1 - y0, bevelEnabled: false, curveSegments: 24 } );
	g.rotateX( - Math.PI / 2 );
	g.translate( 0, y0, 0 );
	return g;

}

/**
 * Splits a geometry made by `slab` into its front and back and its edges, so that each can be a part of its own colour.
 *
 * @param {BufferGeometry} g
 * @return {Array<BufferGeometry>}
 */
function split( g ) {

	const out = g.groups.map( ( { start, count } ) => {

		const part = new BufferGeometry();
		for ( const name of [ 'position', 'normal' ] ) {

			const a = g.attributes[ name ];
			part.setAttribute( name, new Float32BufferAttribute( a.array.slice( start * 3, ( start + count ) * 3 ), 3 ) );

		}

		return part;

	} );
	g.dispose();
	return out;

}

/**
 * Straight bars of one cross-section merged into one geometry, each its profile swept from one end to the other and closed at
 * both, with every triangle turned to face outwards.
 *
 * @param {Array<Array<number>>} profile - [ across, up ] points of a convex outline.
 * @param {Array<Array<number>>} runs - [ start, end, across ] of each bar, along X, or along Z if `alongZ`.
 * @param {boolean} [alongZ=false]
 * @return {BufferGeometry}
 */
function bars( profile, runs, alongZ = false ) {

	const out = [], n = profile.length;
	let cu = 0, cv = 0;
	for ( const [ u, v ] of profile ) {

		cu += u / n;
		cv += v / n;

	}

	const put = ( along, u, v, across ) => alongZ ? [ across + u, v, along ] : [ along, v, across + u ];
	const tri = ( a, b, c, outward ) => {

		const ux = b[ 0 ] - a[ 0 ], uy = b[ 1 ] - a[ 1 ], uz = b[ 2 ] - a[ 2 ], vx = c[ 0 ] - a[ 0 ], vy = c[ 1 ] - a[ 1 ], vz = c[ 2 ] - a[ 2 ];
		const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
		if ( nx * outward[ 0 ] + ny * outward[ 1 ] + nz * outward[ 2 ] < 0 ) out.push( ...a, ...c, ...b );
		else out.push( ...a, ...b, ...c );

	};

	for ( const [ start, end, across ] of runs ) {

		const centre = ( along ) => put( along, cu, cv, across );
		for ( let i = 0; i < n; i ++ ) {

			const [ u0, v0 ] = profile[ i ], [ u1, v1 ] = profile[ ( i + 1 ) % n ];
			const a = put( start, u0, v0, across ), b = put( end, u0, v0, across ), c = put( end, u1, v1, across ), d = put( start, u1, v1, across );
			const o = put( 0, ( u0 + u1 ) / 2 - cu, ( v0 + v1 ) / 2 - cv, 0 ); // outwards from the bar's middle
			tri( a, b, c, o );
			tri( a, c, d, o );

		}

		for ( const [ along, sign ] of [[ start, - 1 ], [ end, 1 ]] ) {

			const c0 = centre( along ), o = alongZ ? [ 0, 0, sign ] : [ sign, 0, 0 ];
			for ( let i = 0; i < n; i ++ ) tri( c0, put( along, ...profile[ i ], across ), put( along, ...profile[ ( i + 1 ) % n ], across ), o );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( out, 3 ) );
	g.computeVertexNormals();
	return g;

}

/**
 * The surface of a band between two lines drawn on the wall of the cut, as a flat part in the plane x = 0 facing +X, from points
 * given as [ along the wall (+Z), up ].
 *
 * @param {Array<Array<number>>} top - Left to right.
 * @param {Array<Array<number>>} bottom - Left to right.
 * @param {string} color
 * @return {Mesh}
 */
function band( top, bottom, color ) {

	const s = new Shape();
	s.moveTo( - top[ 0 ][ 0 ], top[ 0 ][ 1 ] );
	for ( let i = 1; i < top.length; i ++ ) s.lineTo( - top[ i ][ 0 ], top[ i ][ 1 ] );
	for ( let i = bottom.length - 1; i >= 0; i -- ) s.lineTo( - bottom[ i ][ 0 ], bottom[ i ][ 1 ] );
	s.closePath();
	const g = new ShapeGeometry( s );
	g.rotateY( Math.PI / 2 );
	const m = new HeadlightMaterial( { color, cap: 'none' } ); // shaded as the wall it lies on;
	m.side = DoubleSide;
	m.polygonOffset = true;
	m.polygonOffsetFactor = - 2;
	m.polygonOffsetUnits = - 4;
	return new Mesh( g, m );

}

/**
 * A line on a wall at a distance from a profile into the solid below it (or out of it above, for a negative distance): every
 * point of it lies that far from the nearest point of the profile, so that sharp peaks come out rounded as a diffused layer would.
 *
 * @param {function(number):number} height - The profile, µm.
 * @param {number} from - µm along the wall.
 * @param {number} to
 * @param {number} d - µm, positive into the solid.
 * @param {number} [step=0.04]
 * @return {Array<Array<number>>}
 */
function parallel( height, from, to, d, step = 0.04 ) {

	const n = Math.round( ( to - from ) / step ), K = Math.ceil( Math.abs( d ) / step ), p = new Float64Array( n + 1 + 2 * K ), out = [];
	for ( let i = 0; i < p.length; i ++ ) p[ i ] = height( from + ( i - K ) * step );
	for ( let i = 0; i <= n; i ++ ) {

		let y = d > 0 ? Infinity : - Infinity;
		for ( let k = - K; k <= K; k ++ ) {

			const s = d * d - ( k * step ) ** 2;
			if ( s < 0 ) continue;
			const v = p[ i + K + k ] + ( d > 0 ? - Math.sqrt( s ) : Math.sqrt( s ) );
			y = d > 0 ? Math.min( y, v ) : Math.max( y, v );

		}

		out.push( [ from + i * step, y ] );

	}

	return out;

}

const TAN = Math.tan( 54.7 * Math.PI / 180 ); // the faces of the pyramids, exact

/**
 * The textured front near one finger, in micrometres about the top edge of the cut wall at the finger's middle: a row of
 * pyramids cut in half by the wall, rows of whole pyramids behind it, all with faces at 54.7° and bases 1 to 5 µm (the size is
 * assumed), and on the wall the coating, the emitter, the depletion layer and the finger cut across.
 *
 * @param {Object} colors
 * @return {{group: Group, height: function(number):number, tents: Array<Array<number>>}}
 */
function frontPatch( colors ) {

	const random = seededRandom( 7 ), group = new Group(), WIDE = 110, DEEP = 220, SIDE = 80, F = CELL.fingerWidth * 500, FH = CELL.metal * 1000;
	const tents = [];
	for ( let w = - WIDE - 6; w < WIDE + 6; ) {

		const b = 1 + 4 * random();
		tents.push( [ w + b / 2, b ] );
		w += b;

	}

	const height = ( w ) => {

		for ( const [ c, b ] of tents ) if ( Math.abs( w - c ) <= b / 2 ) return ( b / 2 - Math.abs( w - c ) ) * TAN;
		return 0;

	};

	// the pyramids, cut ones first
	const pos = [], face = ( a, b, c ) => pos.push( ...a, ...b, ...c );
	for ( const [ c, b ] of tents ) {

		const h = b / 2 * TAN, T = [ 0, h, c ];
		face( T, [ 0, 0, c - b / 2 ], [ - b / 2, 0, c - b / 2 ] );
		face( T, [ - b / 2, 0, c + b / 2 ], [ 0, 0, c + b / 2 ] );
		face( T, [ - b / 2, 0, c - b / 2 ], [ - b / 2, 0, c + b / 2 ] );

	}

	for ( let u = - 2.2; u > - DEEP; u -= 2.7 ) {

		for ( let w = - WIDE - SIDE; w < WIDE + SIDE; w += 2.7 ) { // wider than the wall, as the rows behind it are seen from the side

			if ( Math.abs( w ) < F - 3 ) continue; // hidden under the finger
			const b = 1 + 4 * random(), uc = Math.min( u + ( random() - 0.5 ) * 1.6, - b / 2 ), wc = w + ( random() - 0.5 ) * 1.6, h = b / 2 * TAN, r = b / 2;
			const T = [ uc, h, wc ], A = [ uc - r, 0, wc - r ], B = [ uc + r, 0, wc - r ], C = [ uc + r, 0, wc + r ], D = [ uc - r, 0, wc + r ];
			face( T, B, A );
			face( T, C, B );
			face( T, D, C );
			face( T, A, D );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.computeVertexNormals();
	const pyramids = new Mesh( g, new HeadlightMaterial( { color: colors.texture, strength: 0.75, cap: 'none' } ) );
	pyramids.material.side = DoubleSide;
	group.add( pyramids );

	// the wall: coating outside the finger, emitter, depletion layer and the finger's silver
	const exact = ( from, to ) => {

		const pts = [[ from, height( from ) ]];
		for ( const [ c, b ] of tents ) {

			if ( c - b / 2 > from && c - b / 2 < to ) pts.push( [ c - b / 2, 0 ] );
			if ( c > from && c < to ) pts.push( [ c, b / 2 * TAN ] );

		}

		pts.push( [ to, height( to ) ] );
		return pts;

	};

	const coat = CELL.coating * 1000, emitter = CELL.emitter * 1000, depletion = CELL.depletion * 1000;
	group.add( band( parallel( height, - WIDE, - F, - coat, 0.02 ), exact( - WIDE, - F ), colors.coating ) );
	group.add( band( parallel( height, F, WIDE, - coat, 0.02 ), exact( F, WIDE ), colors.coating ) );
	group.add( band( exact( - WIDE, WIDE ), parallel( height, - WIDE, WIDE, emitter ), colors.emitter ) );
	group.add( band( parallel( height, - WIDE, WIDE, emitter ), parallel( height, - WIDE, WIDE, emitter + depletion ), colors.depletion ) );
	group.add( band( parallel( height, - WIDE, WIDE, emitter + depletion ), [[ - WIDE, - 6 ], [ WIDE, - 6 ]], colors.silicon ) ); // the wafer inside the cut pyramids
	const top = [];
	for ( let k = 0; k <= 24; k ++ ) {

		const t = Math.PI * k / 24;
		top.push( [ - F * Math.cos( t ), FH * Math.sin( t ) ] );

	}

	group.add( band( top, exact( - F, F ), colors.silver ) );
	for ( const m of group.children ) if ( m !== pyramids ) m.position.x = 0.004;
	return { group, height, tents };

}

/**
 * The rear at the edge of one laser opening, in micrometres about the bottom of the silicon on the cut wall: aluminium oxide and
 * silicon nitride under the silicon to one side, and on the other the aluminium reaching the silicon through the opening.
 *
 * @param {Object} colors
 * @return {Group}
 */
function rearPatch( colors ) {

	const group = new Group(), L = - 60, R = CELL.opening * 1000, a = CELL.alox * 1000, n = CELL.rearNitride * 1000, al = CELL.aluminium * 1000;
	group.add( band( [[ L, 0 ], [ 0, 0 ]], [[ L, - a ], [ 0, - a ]], colors.alox ) );
	group.add( band( [[ L, - a ], [ 0, - a ]], [[ L, - a - n ], [ 0, - a - n ]], colors.rearNitride ) );
	group.add( band( [[ L, - a - n ], [ 0, - a - n ], [ 0, 0 ], [ R, 0 ]], [[ L, - al ], [ R, - al ]], colors.aluminium ) );
	for ( const m of group.children ) m.position.x = 0.002;
	return group;

}

const XA = - 1.4, XB = 1.6, ZA = - 1.6, ZB = 1.6; // the window cut through the cell, mm, across the middle busbar
const ZF = - 0.75; // the finger whose cut end the closer views look at
const ZR = - 0.3; // where the closer view of the rear looks, at the edge of a laser opening

/**
 * The cell with a window cut through it near its middle, and the finer parts that the closer views need: the textured front at
 * one finger and the rear at one laser opening.
 *
 * @return {Object}
 */
function cellModel() {

	const P = palette();
	const colors = {
		front: '#24345F', silicon: '#6B7079', silver: '#D6D8DC', aluminium: '#B9BDC4', texture: '#2D417A',
		coating: '#4A66B8', emitter: mix( '#6B7079', P.c3, 0.55 ), depletion: '#A4A8AF', alox: '#E2D6AE', rearNitride: '#8E9CC8'
	};
	const root = new Group(), outline = cellOutline( [ XA, XB, ZA, ZB ] ), h = CELL.side / 2, R = CELL.radius;

	const [ faces, edges ] = split( slab( outline, - CELL.wafer, 0 ) );
	const wafer = inkedMesh( faces, { color: colors.front, cap: 'none', lineTint: 0.5 } ), walls = inkedMesh( edges, { color: colors.silicon, cap: 'none' } );
	const aluminium = inkedMesh( slab( outline, - CELL.wafer - CELL.aluminium, - CELL.wafer ), { color: colors.aluminium, cap: 'none' } );

	// fingers along X, broken by the corners and the window
	const fingerProfile = [], FW = CELL.fingerWidth / 2;
	for ( let k = 0; k <= 10; k ++ ) {

		const t = Math.PI * k / 10;
		fingerProfile.push( [ FW * Math.cos( t ), CELL.metal * Math.sin( t ) ] );

	}

	const fingerRuns = [], count = Math.floor( ( CELL.side - 2 * CELL.margin ) / CELL.fingerPitch ) + 1;
	for ( let j = 0; j < count; j ++ ) {

		const z = ( j - ( count - 1 ) / 2 ) * CELL.fingerPitch, reach = Math.min( h, Math.sqrt( R * R - z * z ) ) - CELL.margin;
		if ( z > ZA && z < ZB ) {

			fingerRuns.push( [ - reach, XA, z ], [ XB, reach, z ] );

		} else fingerRuns.push( [ - reach, reach, z ] );

	}

	const fingers = inkedMesh( bars( fingerProfile, fingerRuns ), { color: colors.silver, line: '#9EA4AE', cap: 'none' } );
	const busbarRuns = [], BW = CELL.busbarWidth / 2, end = h - CELL.margin;
	for ( let i = 0; i < CELL.busbars; i ++ ) {

		const x = ( i - ( CELL.busbars - 1 ) / 2 ) * CELL.busbarPitch;
		if ( x > XA && x < XB ) busbarRuns.push( [ - end, ZA, x ], [ ZB, end, x ] );
		else busbarRuns.push( [ - end, end, x ] );

	}

	const busbars = inkedMesh( bars( [[ BW, 0 ], [ BW, CELL.metal ], [ - BW, CELL.metal ], [ - BW, 0 ]], busbarRuns, true ), { color: colors.silver, line: '#8E949E', cap: 'none' } );
	root.add( wafer, walls, aluminium, fingers, busbars );

	const front = frontPatch( colors );
	front.group.position.set( XA, 0, ZF );
	front.group.scale.setScalar( 1e-3 );
	const rear = rearPatch( colors );
	rear.position.set( XA, - CELL.wafer, ZR );
	rear.scale.setScalar( 1e-3 );
	root.add( front.group, rear );
	return { root, front, rear, colors, fingerCount: count };

}

/**
 * The text of a length on a scale bar.
 *
 * @param {number} mm
 * @return {string}
 */
function lengthText( mm ) {

	if ( mm >= 1 ) return `${ + mm.toPrecision( 3 ) } mm`;
	if ( mm >= 1e-3 ) return `${ + ( mm * 1000 ).toPrecision( 3 ) } µm`;
	return `${ + ( mm * 1e6 ).toPrecision( 3 ) } nm`;

}

/** Round lengths for scale bars from 10 nm to 100 mm, with their text, made once. */
const LENGTHS = [];
for ( let k = - 5; k <= 2; k ++ ) for ( const m of [ 1, 2, 5 ] ) LENGTHS.push( [ m * Math.pow( 10, k ), lengthText( m * Math.pow( 10, k ) ) ] );

/**
 * A scale bar of a round length near a wanted size.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left end, px.
 * @param {number} y
 * @param {number} perMm - px for each millimetre.
 * @param {number} want - About how long, px.
 * @param {string} color
 * @param {number} size - Of the text, px.
 */
function scaleBar( ctx, x, y, perMm, want, color, size ) {

	let best = LENGTHS[ 0 ];
	for ( const item of LENGTHS ) if ( item[ 0 ] * perMm <= want ) best = item;
	const w = best[ 0 ] * perMm;
	line( ctx, x, y, x + w, y, color, 2 );
	line( ctx, x, y - 4, x, y + 4, color, 1.5 );
	line( ctx, x + w, y - 4, x + w, y + 4, color, 1.5 );
	write( ctx, best[ 1 ], x + w + 8, y, color, size, 'left' );

}

// --- drawing helpers for the flat figures --------------------------------------------------------------

/** Nice numbers for the ticks of a depth ruler, each with its text, made once. */
const TICKS = [];
for ( let k = - 2; k <= 3; k ++ ) for ( const m of [ 1, 2, 5 ] ) {

	const v = m * Math.pow( 10, k );
	TICKS.push( [ v, v < 1 ? `${ + v.toPrecision( 2 ) } µm` : `${ v } µm` ] );

}

const _depthLabels = new Map();

/**
 * The text of a depth on a ruler, made once for each depth.
 *
 * @param {number} v - µm.
 * @return {string}
 */
function depthLabel( v ) {

	let text = _depthLabels.get( v );
	if ( text === undefined ) _depthLabels.set( v, text = `${ + v.toPrecision( 3 ) } µm` );
	return text;

}

/**
 * The step between ticks of a ruler that spans a length, about five of them.
 *
 * @param {number} span
 * @return {number} Index in `TICKS`.
 */
function tickStep( span ) {

	let i = 0;
	while ( i < TICKS.length - 1 && TICKS[ i ][ 0 ] * 5 < span ) i ++;
	return i;

}

/**
 * Numbers too large for plain digits as a mantissa and a power of ten, put together again only when they change.
 *
 * @param {string} template - `{0}` stands for the number.
 * @return {function(number):string}
 */
function scientific( template ) {

	const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
	let shown = NaN, text = '';
	return ( v ) => {

		if ( v <= 0 ) return template.replace( '{0}', '0' );
		const e = Math.floor( Math.log10( v ) ), m = Math.round( v / Math.pow( 10, e ) * 10 ) / 10, key = m * 1000 + e;
		if ( key !== shown ) {

			shown = key;
			const p = String( e ).split( '' ).map( ( d ) => SUP[ d ] ).join( '' );
			text = template.replace( '{0}', `${ m.toFixed( 1 ) } × 10${ p }` );

		}

		return text;

	};

}

/**
 * A wave of light as a short wavy stroke going down, drawn from points made once.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} pts - Scratch room for 24 points.
 * @param {number} x
 * @param {number} y - Its front end.
 * @param {number} length - px.
 * @param {number} phase
 * @param {string} color
 * @param {number} alpha
 */
function photon( ctx, pts, x, y, length, phase, color, alpha ) {

	if ( alpha <= 0.01 ) return;
	const n = pts.length / 2;
	for ( let i = 0; i < n; i ++ ) {

		const t = i / ( n - 1 );
		pts[ 2 * i ] = x + Math.sin( t * 9 + phase ) * 3.2 * Math.sin( Math.PI * t );
		pts[ 2 * i + 1 ] = y - length * ( 1 - t );

	}

	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.beginPath();
	ctx.moveTo( pts[ 0 ], pts[ 1 ] );
	for ( let i = 1; i < n; i ++ ) ctx.lineTo( pts[ 2 * i ], pts[ 2 * i + 1 ] );
	ctx.strokeStyle = color;
	ctx.lineWidth = 2.2;
	ctx.lineCap = 'round';
	ctx.stroke();
	ctx.globalAlpha = before;

}

/**
 * An electron, a dot with a minus sign, or a hole, a ring with a plus.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {boolean} hole
 * @param {number} r - px.
 * @param {number} alpha
 */
function carrier( ctx, x, y, hole, r, alpha ) {

	if ( alpha <= 0.01 ) return;
	const P = palette(), before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	if ( hole ) {

		circle( ctx, x, y, r, P.paper, P.c1, 1.8 );
		line( ctx, x - r * 0.5, y, x + r * 0.5, y, P.c1, 1.4 );
		line( ctx, x, y - r * 0.5, x, y + r * 0.5, P.c1, 1.4 );

	} else {

		circle( ctx, x, y, r, P.c3 );
		line( ctx, x - r * 0.5, y, x + r * 0.5, y, P.paper, 1.4 );

	}

	ctx.globalAlpha = before;

}

const BOX = () => ( { x: 0, y: 0, w: 0, h: 0 } );
const DASH = [ 5, 4 ];

/**
 * Axes for a plot: lines along the left and the bottom, ticks and their numbers, and the names of the axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Array<Array>} across - [ position from 0 to 1, text ].
 * @param {Array<Array>} up - [ position from 0 to 1, text ].
 * @param {string} xName
 * @param {string} yName
 * @param {number} size
 */
function axes( ctx, b, across, up, xName, yName, size ) {

	const P = palette(), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 );
	for ( const [ u, text ] of across ) {

		const x = b.x + b.w * u;
		if ( u > 0 ) line( ctx, x, b.y, x, b.y + b.h, faint, 1 );
		line( ctx, x, b.y + b.h, x, b.y + b.h + 4, ink, 1 );
		write( ctx, text, x, b.y + b.h + size * 0.95, P.muted, size );

	}

	for ( const [ u, text ] of up ) {

		const y = b.y + b.h * ( 1 - u );
		if ( u > 0 ) line( ctx, b.x, y, b.x + b.w, y, faint, 1 );
		line( ctx, b.x - 4, y, b.x, y, ink, 1 );
		write( ctx, text, b.x - 7, y, P.muted, size, 'right' );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	if ( xName ) write( ctx, xName, b.x + b.w, b.y + b.h + size * 2.2, P.muted, size, 'right' );
	if ( yName ) write( ctx, yName, b.x, b.y - size * 0.95, P.muted, size, 'left' );

}

/**
 * Fills a band of a section in a colour, between two heights in px, clipped to a box.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {number} y0
 * @param {number} y1
 * @param {string} color
 */
function layer( ctx, b, y0, y1, color ) {

	const top = Math.max( b.y, Math.min( y0, y1 ) ), bottom = Math.min( b.y + b.h, Math.max( y0, y1 ) );
	if ( bottom <= top ) return;
	ctx.fillStyle = color;
	ctx.fillRect( b.x, top, b.w, bottom - top );

}

// --- figures --------------------------------------------------------------------------------------------


export const figures = [
	{
		id: 'cell-cut',
		title: 'One cell cut open',
		text: 'Cut open, one of the panel’s sixty cells is a slice of silicon 156.75 millimetres square and 180 micrometres thick, both sizes assumed from the industry’s usual wafer, whose face carries five silver <span class="naz-c0">busbars</span> half a millimetre wide and about a hundred <span class="naz-c0">fingers</span> just 46 micrometres wide, and looking closer the silicon under them is etched into pyramids with faces at 54.7 degrees and coated with about 75 nanometres of blue <span class="naz-c3">silicon nitride</span> that keeps light from bouncing off, below which lie a phosphorus-rich <span class="naz-c3">n-type emitter</span> less than half a micrometre deep and then the boron-doped <span class="naz-c1">p-type wafer</span>, while on the back the aluminium reaches the silicon only through lines opened in two films ten and a hundred nanometres thick, all of it drawn after a documented industrial five-busbar PERC cell that stands in for the maker’s own cell, with the pyramid sizes, the height of the silver, the coating and film thicknesses, the finger spacing and the size of the rear openings assumed.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const P = palette(), s = stage( { drag: false } ), model = cellModel(), { root, front } = model;
			s.root.add( root );

			// the views, each with the room it needs, mm, and the way it is seen
			const t = front.tents.reduce( ( best, x ) => Math.abs( x[ 0 ] + 34 ) < Math.abs( best[ 0 ] + 34 ) ? x : best, front.tents[ 0 ] );
			const flank = [ t[ 0 ] + t[ 1 ] / 4, t[ 1 ] / 4 * TAN ]; // the middle of one face of a cut pyramid, µm
			const STOPS = [
				{ euler: [ 0.72, - 0.6, 0 ], centre: [ 0, - 4, 4 ], w: 118, h: 64 },
				{ euler: [ 0.42, - 0.8, 0 ], centre: [ XA + 0.25, - 0.1, ZA + 0.25 ], w: 1.45, h: 0.8 },
				{ euler: [ 0.33, - 1.22, 0 ], centre: [ XA, 0.004, ZF - 0.004 ], w: 0.062, h: 0.036 },
				{ euler: [ 0.14, - 1.42, 0 ], centre: [ XA, flank[ 1 ] / 1000 - 0.0003, ZF + flank[ 0 ] / 1000 ], w: 0.0021, h: 0.0012 },
				{ euler: [ 0.12, - 1.42, 0 ], centre: [ XA, - CELL.wafer - 0.00004, ZR + 0.00002 ], w: 0.00052, h: 0.0003 }
			].map( ( v ) => ( { q: new Quaternion().setFromEuler( new Euler( ...v.euler ) ), c: new Vector3( ...v.centre ), w: v.w, h: v.h } ) );

			// names at each view, in the cell's millimetres
			const um = ( w, y ) => [ XA, y / 1000, ZF + w / 1000 ], rum = ( w, y ) => [ XA, - CELL.wafer + y / 1000, ZR + w / 1000 ];
			const slant = Math.hypot( TAN, 1 ), fl = ( d ) => um( flank[ 0 ] - TAN * d / slant, flank[ 1 ] - d / slant ); // d µm in from the face

			const NAMES = [
				[
					[ 'busbar, 0.5 mm wide', root, CELL.busbarPitch, CELL.metal, - 50, P.c0 ],
					[ 'about 100 fingers, 46 µm wide', root, - 44, CELL.metal, CELL.fingerPitch * 20.5, P.c0 ],
					[ 'cut through the cell', root, XA, 0, ZA, P.text ],
					[ 'silicon nitride face', root, - 40, 0, 45, P.c3 ],
					[ '156.75 mm square, corners on a 210 mm circle', root, 70, 0, CELL.side / 2, P.muted ]
				],
				[
					[ 'busbar cut across, 0.5 mm', root, 0, CELL.metal * 0.5, ZA, P.c0 ],
					[ 'finger cut across', root, XA, CELL.metal * 0.5, - 0.75, P.c0 ],
					[ 'p-type silicon wafer, 180 µm', root, XA + 0.15, - 0.08, ZA, P.c1 ],
					[ 'rear aluminium', root, XA + 0.5, - CELL.wafer - CELL.aluminium / 2, ZA, P.muted ],
					[ 'face, coated and textured', root, XA - 0.5, 0, ZA - 0.2, P.c3 ]
				],
				[
					[ 'silver finger, 46 µm wide', root, ...um( 6, 16 ), P.c0 ],
					[ 'pyramids, faces at 54.7°', root, ...um( - 40, 2.2 ), P.c3 ],
					[ 'coating and emitter, too thin to see here', root, ...um( 40, - 0.3 ), P.c3 ],
					[ 'p-type wafer', root, ...um( 34, - 16 ), P.c1 ]
				],
				[
					[ 'silicon nitride, 75 nm', root, ...fl( - 0.04 ), P.c3 ],
					[ 'n-type emitter, 0.4 µm', root, ...fl( 0.2 ), P.c3 ],
					[ 'depletion layer, about 0.45 µm', root, ...fl( 0.62 ), P.text ],
					[ 'p-type base', root, ...fl( 1.2 ), P.c1 ],
				],
				[
					[ 'p-type silicon', root, ...rum( - 0.25, 0.12 ), P.c1 ],
					[ 'aluminium oxide, 10 nm', root, ...rum( - 0.22, - 0.005 ), P.muted ],
					[ 'silicon nitride, 100 nm', root, ...rum( - 0.3, - 0.06 ), P.c3 ],
					[ 'aluminium', root, ...rum( - 0.12, - 0.22 ), P.muted ],
					[ 'opening, aluminium meets silicon', root, ...rum( 0.18, - 0.01 ), P.text ]
				]
			].map( ( list ) => columns( list ) );
			const CAPTIONS = [
				'the whole cell, seen from a corner',
				'a corner of a window cut through the middle busbar',
				'where a finger meets the textured face',
				'the face of one pyramid, sizes of layers assumed',
				'the rear, at the edge of one opening'
			];

			// a flight from wherever the view is to the chosen one, drawing back far enough on the way to keep both in sight
			const from = { q: new Quaternion().copy( STOPS[ 0 ].q ), c: new Vector3().copy( STOPS[ 0 ].c ), half: 1, stop: 0 };
			const now = { q: new Quaternion().copy( STOPS[ 0 ].q ), c: new Vector3().copy( STOPS[ 0 ].c ), half: 1 };
			const flight = { to: 0, u: 1, time: 1, lift: 0 }, SAMPLES = 24;
			const stopHalf = ( stop, aspect ) => Math.max( stop.h, stop.w / aspect );
			/** The height framed at a point of the flight, 0 to 1. */
			const halfAt = ( e, ha, hb ) => Math.exp( Math.log( ha ) + ( Math.log( hb ) - Math.log( ha ) ) * e + flight.lift * Math.sin( Math.PI * e ) );
			const fig = new Figure( container, {
				aspect: shape( 1.5 ),
				animated: true,
				label: 'A solar cell seen whole and then closer and closer at a window cut through it, down to its coatings, emitter and rear films',
				params: { view: 0 },
				setup( f ) {

					from.half = now.half = stopHalf( STOPS[ 0 ], f.width / f.height );

				},
				onParam( f, key, value ) {

					if ( key !== 'view' ) return;
					const aspect = f.width / f.height, B = STOPS[ value ], hb = stopHalf( B, aspect );
					from.q.copy( now.q );
					from.c.copy( now.c );
					from.half = now.half;
					from.stop = flight.u >= 1 ? flight.to : - 1;
					flight.to = value;
					flight.u = f.playing ? 0 : 1;
					// draw back until both ends fit in the view, then move across, then close in
					const reach = from.c.distanceTo( B.c ) * 0.75, high = Math.max( from.half, hb ), middle = ( Math.log( from.half ) + Math.log( hb ) ) / 2;
					flight.lift = Math.max( 0, Math.log( Math.max( high, reach ) ) - middle );
					flight.time = Math.min( 2.6, 0.7 + 0.11 * ( Math.abs( Math.log( hb / from.half ) ) + 2 * flight.lift ) );

				},
				update( f, dt ) {

					flight.u = Math.min( 1, flight.u + dt / flight.time );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, B = STOPS[ flight.to ], e = smoothstep( 0, 1, flight.u ), ha = from.half, hb = stopHalf( B, W / H );
					const half = halfAt( e, ha, hb );
					// the centre moves in step with how far back the view is, so that it never sweeps across faster than the view can follow
					let done = 0, all = 0;
					for ( let i = 0; i < SAMPLES; i ++ ) {

						const h = halfAt( ( i + 0.5 ) / SAMPLES, ha, hb );
						all += h;
						if ( ( i + 0.5 ) / SAMPLES < e ) done += h;

					}

					const along = e >= 1 ? 1 : done / all;
					now.c.copy( from.c ).lerp( B.c, along );
					now.q.slerpQuaternions( from.q, B.q, e );
					now.half = half;
					// the camera keeps close to what it sees, so that films a few nanometres thick keep their depth
					const D = Math.max( 12 * half, 1e-4 );
					s.camera.position.set( 0, 0, 2 * D );
					s.camera.near = D * 0.2;
					s.camera.far = D * 3.8;
					front.group.visible = half < 0.25;
					model.rear.visible = half < 0.02;
					s.frame( f, half, now.c, now.q );
					f.renderScene( s.scene, s.camera );

					const size = labelSize( 15 ), arrive = smoothstep( 0.8, 1, flight.u ), leave = 1 - smoothstep( 0, 0.2, flight.u );
					for ( let i = 0; i < NAMES.length; i ++ ) {

						const alpha = Math.max( i === flight.to ? arrive : 0, i === from.stop ? leave : 0 );
						NAMES[ i ]( f, ctx, s.camera, alpha );
						write( ctx, CAPTIONS[ i ], W / 2, size * 1.1, P.muted, size, 'center', alpha );

					}

					scaleBar( ctx, W / 2 - 60, H - size * 1.2, H / ( 2 * half ), Math.min( 160, W * 0.24 ), P.ink, size );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'Whole', 'Cut', 'Finger', 'Surface', 'Rear' ], { label: 'How close the cell is seen' } );
			return fig;

		}
	},
	{
		id: 'cell-light',
		title: 'How deep each colour goes',
		text: 'Light of each colour is absorbed in the silicon at its own depth, each photon freeing an <span class="naz-c3">electron</span> and leaving a <span class="naz-c1">hole</span> where it stops, and while blue light is gone within the first tenth of a micrometre, red light reaches a few micrometres and near-infrared light tens or hundreds, so that the faded column beside the section, which shows the light left at each depth falling away exponentially, explains why the junction lies within half a micrometre of the face and why the wafer has to be about 180 micrometres thick, the depths being measured values for pure silicon joined between the tabulated colours and the wafer’s thickness assumed.',
		controls: [ 'slider' ],
		build( container, nmEl ) {

			const P = palette(), SECTION = BOX(), OVER = BOX(), PLOT = BOX(), N = 28, M = 56, pts = new Float32Array( 48 );
			const ph = { x: new Float32Array( N ), d: new Float32Array( N ), stop: new Float32Array( N ), live: new Uint8Array( N ), phase: new Float32Array( N ) };
			const pair = { x: new Float32Array( M ), d: new Float32Array( M ), age: new Float32Array( M ), live: new Uint8Array( M ), dx: new Float32Array( M ), dy: new Float32Array( M ) };
			const random = seededRandom( 3 );
			const nmText = reading( '{0} nm', 0 ), irText = reading( '{0} nm, infrared', 0 ), eText = reading( 'photon {0} eV', 2 ), depthText = [ reading( 'absorption depth {0} µm', 2 ), reading( 'absorption depth {0} µm', 1 ), reading( 'absorption depth {0} µm', 0 ) ];
			const fracText = reading( 'absorbed within 180 µm {0} %', 1 ), WAFER = CELL.wafer * 1000, AL = CELL.aluminium * 1000;
			const LOW = 0.05, HIGH = 5000, across = [ 400, 500, 600, 700, 800, 900, 1000, 1100 ].map( ( v ) => [ ( v - 400 ) / 700, String( v ) ] );
			const up = [[ 0.1, '0.1' ], [ 1, '1' ], [ 10, '10' ], [ 100, '100' ], [ 1000, '1000' ]].map( ( [ v, t ] ) => [ Math.log( v / LOW ) / Math.log( HIGH / LOW ), t ] );
			let view = 3, spawn = 0, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.5,
				animated: true,
				fixedStep: 1 / 60,
				label: 'Photons of a chosen colour entering a slice of a solar cell and being absorbed at depths that grow with the wavelength, each leaving an electron and a hole',
				params: { nm: 600 },
				resize( f ) {

					wide = f.width >= 600;

				},
				onParam( f, key ) {

					if ( key !== 'nm' ) return;
					const L = absorptionDepth( f.params.nm );
					for ( let i = 0; i < N; i ++ ) if ( ph.live[ i ] ) ph.stop[ i ] = Math.min( WAFER, - L * Math.log( 1 - random() ) );

				},
				step( f, h ) {

					const L = absorptionDepth( f.params.nm ), target = Math.min( WAFER + AL, Math.max( 1.2, 2.8 * L ) );
					view = Math.exp( Math.log( view ) + ( Math.log( target ) - Math.log( view ) ) * Math.min( 1, h * 3 ) );
					spawn += h * 3.2;
					while ( spawn >= 1 ) {

						spawn -= 1;
						for ( let i = 0; i < N; i ++ ) if ( ! ph.live[ i ] ) {

							ph.live[ i ] = 1;
							ph.x[ i ] = 0.06 + 0.88 * random();
							ph.d[ i ] = - view * 0.12;
							ph.stop[ i ] = Math.min( WAFER, - L * Math.log( 1 - random() ) );
							ph.phase[ i ] = random() * 6;
							break;

						}

					}

					for ( let i = 0; i < N; i ++ ) {

						if ( ! ph.live[ i ] ) continue;
						ph.d[ i ] += h * view * 0.75;
						ph.phase[ i ] += h * 14;
						if ( ph.d[ i ] < ph.stop[ i ] ) continue;
						ph.live[ i ] = 0;
						if ( ph.stop[ i ] >= WAFER ) continue; // it reaches the rear
						for ( let j = 0; j < M; j ++ ) if ( ! pair.live[ j ] ) {

							pair.live[ j ] = 1;
							pair.x[ j ] = ph.x[ i ];
							pair.d[ j ] = ph.stop[ i ];
							pair.age[ j ] = 0;
							pair.dx[ j ] = 0;
							pair.dy[ j ] = 0;
							break;

						}

					}

					for ( let j = 0; j < M; j ++ ) {

						if ( ! pair.live[ j ] ) continue;
						pair.age[ j ] += h;
						// the two wander apart a little
						pair.dx[ j ] += ( random() - 0.5 ) * 0.9 * Math.sqrt( h ) * 6;
						pair.dy[ j ] += ( random() - 0.5 ) * 0.9 * Math.sqrt( h ) * 6;
						if ( pair.age[ j ] > 2.6 ) pair.live[ j ] = 0;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), nm = f.params.nm, L = absorptionDepth( nm ), color = lightColor( nm );
					const top = fs * 3;
					OVER.x = wide ? W * 0.03 : W * 0.05; OVER.w = wide ? W * 0.05 : W * 0.08; OVER.y = top; OVER.h = wide ? H - top - fs * 4.2 : H * 0.47;
					SECTION.x = OVER.x + OVER.w + ( wide ? W * 0.12 : W * 0.2 ); SECTION.w = wide ? W * 0.3 : W * 0.6; SECTION.y = OVER.y; SECTION.h = OVER.h;
					PLOT.x = wide ? W * 0.62 : W * 0.15; PLOT.w = wide ? W * 0.35 : W * 0.8; PLOT.y = wide ? top + fs * 0.5 : SECTION.y + SECTION.h + fs * 4; PLOT.h = wide ? H * 0.5 : H * 0.22;

					// the section, its depth scale following the light
					const lead = view * 0.08, Y = ( d ) => SECTION.y + SECTION.h * ( d + lead ) / ( view + lead );
					layer( ctx, SECTION, Y( - lead ), Y( 0 ), P.paper );
					layer( ctx, SECTION, Y( - CELL.coating * 1000 ), Y( 0 ), '#4A66B8' );
					layer( ctx, SECTION, Y( 0 ), Y( CELL.emitter * 1000 ), faded( P.c3, 0.28 ) );
					layer( ctx, SECTION, Y( CELL.emitter * 1000 ), Y( ( CELL.emitter + CELL.depletion ) * 1000 ), faded( P.ink, 0.05 ) );
					layer( ctx, SECTION, Y( ( CELL.emitter + CELL.depletion ) * 1000 ), Y( WAFER ), faded( P.c1, 0.14 ) );
					layer( ctx, SECTION, Y( WAFER ), Y( WAFER + AL ), '#B9BDC4' );
					// the light left at each depth
					const before = ctx.globalAlpha;
					for ( let i = 0; i < 64; i ++ ) {

						const d0 = view * i / 64, d1 = view * ( i + 1 ) / 64;
						if ( d0 > WAFER ) break;
						ctx.globalAlpha = before * 0.42 * Math.exp( - ( d0 + d1 ) / 2 / L );
						ctx.fillStyle = color;
						const ya = Math.round( Y( d0 ) ), yb = Math.round( Y( Math.min( d1, WAFER ) ) );
						ctx.fillRect( SECTION.x + 1, ya, SECTION.w - 2, yb - ya );

					}

					ctx.globalAlpha = before;
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.lineWidth = 1;
					ctx.strokeRect( SECTION.x, Y( 0 ), SECTION.w, Math.min( SECTION.y + SECTION.h, Y( WAFER + AL ) ) - Y( 0 ) );
					// the ruler
					const step = TICKS[ tickStep( view ) ][ 0 ];
					for ( let k = 0; k * step <= view + 1e-9; k ++ ) {

						const y = Y( k * step );
						line( ctx, SECTION.x - 5, y, SECTION.x, y, faded( P.ink, 0.5 ), 1 );
						if ( k > 0 ) {

							write( ctx, depthLabel( Math.round( k * step * 1e6 ) / 1e6 ), SECTION.x - 8, y, P.muted, small, 'right' );

						}

					}

					write( ctx, 'depth', SECTION.x - 8, Y( 0 ), P.muted, small, 'right' );
					// names of the layers that are large enough to see
					const name = ( text, d0, d1, c ) => {

						const y0 = Math.max( Y( d0 ), SECTION.y ), y1 = Math.min( Y( d1 ), SECTION.y + SECTION.h );
						if ( y1 - y0 > small * 1.2 ) write( ctx, text, SECTION.x + SECTION.w - 6, ( y0 + y1 ) / 2, c, small, 'right', smoothstep( small * 1.2, small * 2.4, y1 - y0 ) );

					};

					name( 'silicon nitride', - CELL.coating * 1000, 0, P.c3 );
					name( 'emitter', 0, CELL.emitter * 1000, P.c3 );
					name( 'depletion', CELL.emitter * 1000, ( CELL.emitter + CELL.depletion ) * 1000, P.muted );
					name( 'p-type wafer', ( CELL.emitter + CELL.depletion ) * 1000, WAFER, P.c1 );
					name( 'aluminium', WAFER, WAFER + AL, P.muted );
					// photons and the pairs they leave
					ctx.save();
					ctx.beginPath();
					ctx.rect( SECTION.x, SECTION.y - fs * 2, SECTION.w, SECTION.h + fs * 2 );
					ctx.clip();
					for ( let i = 0; i < N; i ++ ) if ( ph.live[ i ] ) photon( ctx, pts, SECTION.x + SECTION.w * ph.x[ i ], Y( ph.d[ i ] ), Math.min( 34, SECTION.h * 0.12 ), ph.phase[ i ], color, 1 );
					for ( let j = 0; j < M; j ++ ) {

						if ( ! pair.live[ j ] ) continue;
						const a = smoothstep( 0, 0.15, pair.age[ j ] ) * ( 1 - smoothstep( 1.8, 2.6, pair.age[ j ] ) ), x = SECTION.x + SECTION.w * pair.x[ j ], y = Y( pair.d[ j ] );
						if ( pair.age[ j ] < 0.3 ) circle( ctx, x, y, 4 + 30 * pair.age[ j ], null, withAlpha( color, 1 - pair.age[ j ] / 0.3 ), 1.5 );
						carrier( ctx, x - 5 + pair.dx[ j ], y + pair.dy[ j ], false, 4.2, a );
						carrier( ctx, x + 5 - pair.dx[ j ] * 0.6, y - pair.dy[ j ] * 0.6, true, 4.2, a );

					}

					ctx.restore();
					if ( absorbedFraction( nm ) < 0.9 ) write( ctx, 'much of it reaches the rear', SECTION.x + SECTION.w / 2, Math.min( SECTION.y + SECTION.h, Y( WAFER ) ) - small, P.text, small );

					// the whole wafer, with the part shown beside it
					const OY = ( d ) => OVER.y + OVER.h * d / ( WAFER + AL );
					layer( ctx, OVER, OY( 0 ), OY( WAFER ), faded( P.c1, 0.14 ) );
					layer( ctx, OVER, OY( WAFER ), OY( WAFER + AL ), '#B9BDC4' );
					for ( let i = 0; i < 90; i ++ ) {

						const d0 = WAFER * i / 90;
						ctx.globalAlpha = before * 0.42 * Math.exp( - ( d0 + WAFER / 180 ) / L );
						ctx.fillStyle = color;
						const ya = Math.round( OY( d0 ) ), yb = Math.round( OY( d0 + WAFER / 90 ) );
						ctx.fillRect( OVER.x, ya, OVER.w, yb - ya );

					}

					ctx.globalAlpha = before;
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.strokeRect( OVER.x, OVER.y, OVER.w, OVER.h );
					const vy = OY( Math.min( view, WAFER + AL ) );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 1.5;
					ctx.strokeRect( OVER.x - 3, OVER.y - 3, OVER.w + 6, Math.max( 2, vy - OVER.y ) + 6 );
					line( ctx, OVER.x + OVER.w + 3, OVER.y - 3, SECTION.x, SECTION.y, faded( P.ink, 0.3 ), 1 );
					line( ctx, OVER.x + OVER.w + 3, vy + 3, SECTION.x, Y( Math.min( view, WAFER + AL ) ), faded( P.ink, 0.3 ), 1 );
					write( ctx, 'whole wafer', OVER.x, OVER.y - fs * 1.6, P.muted, small, 'left' );

					// absorption depth against wavelength
					axes( ctx, PLOT, across, up, 'wavelength, nm', 'absorption depth, µm', small );
					const PX = ( v ) => PLOT.x + PLOT.w * ( v - 400 ) / 700, PY = ( d ) => PLOT.y + PLOT.h * ( 1 - Math.log( Math.min( HIGH, Math.max( LOW, d ) ) / LOW ) / Math.log( HIGH / LOW ) );
					for ( let v = 400; v < 1100; v += 5 ) {

						ctx.fillStyle = lightColor( v + 2.5 );
						ctx.fillRect( PX( v ), PLOT.y + PLOT.h + 1, PX( v + 5 ) - PX( v ) + 0.5, 4 );

					}

					line( ctx, PLOT.x, PY( WAFER ), PLOT.x + PLOT.w, PY( WAFER ), faded( P.ink, 0.45 ), 1, DASH );
					write( ctx, 'wafer, 180 µm', PLOT.x + 6, PY( WAFER ) - small * 0.8, P.muted, small, 'left' );
					line( ctx, PLOT.x, PY( 0.4 ), PLOT.x + PLOT.w, PY( 0.4 ), faded( P.c3, 0.6 ), 1, DASH );
					write( ctx, 'emitter, 0.4 µm', PLOT.x + PLOT.w - 4, PY( 0.4 ) + small * 0.9, P.c3, small, 'right' );
					ctx.beginPath();
					for ( let i = 0; i < ABSORB.nm.length; i ++ ) i === 0 ? ctx.moveTo( PX( ABSORB.nm[ i ] ), PY( ABSORB.um[ i ] ) ) : ctx.lineTo( PX( ABSORB.nm[ i ] ), PY( ABSORB.um[ i ] ) );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 2;
					ctx.stroke();
					for ( let i = 0; i < ABSORB.nm.length; i ++ ) circle( ctx, PX( ABSORB.nm[ i ] ), PY( ABSORB.um[ i ] ), 3.2, P.paper, P.ink, 1.3 );
					const mx = PX( nm );
					line( ctx, mx, PLOT.y, mx, PLOT.y + PLOT.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, mx, PY( L ), 6, color, P.paper, 2 );

					// the readings
					const rx = wide ? PLOT.x + PLOT.w / 2 : W / 2, ry = PLOT.y + PLOT.h + fs * 3.6, gap = fs * 1.35;
					const depthLine = depthText[ L < 1 ? 0 : L < 100 ? 1 : 2 ];
					if ( wide ) {

						write( ctx, ( nm > 700 ? irText : nmText )( nm ), rx, ry, color, fs );
						write( ctx, eText( HC / nm ), rx, ry + gap, P.text, fs );
						write( ctx, depthLine( L ), rx, ry + 2 * gap, P.text, fs );
						write( ctx, fracText( 100 * absorbedFraction( nm ) ), rx, ry + 3 * gap, P.text, fs );

					} else {

						write( ctx, nmText( nm ), W * 0.25, ry, color, fs );
						write( ctx, eText( HC / nm ), W * 0.7, ry, P.text, fs );
						write( ctx, depthLine( L ), W * 0.3, ry + gap, P.text, small );
						write( ctx, fracText( 100 * absorbedFraction( nm ) ), W * 0.74, ry + gap, P.text, small );

					}

					// the key
					const ky = SECTION.y - fs * 1.6;
					carrier( ctx, SECTION.x + 6, ky, false, 4.2, 1 );
					write( ctx, 'electron', SECTION.x + 16, ky, P.c3, small, 'left' );
					carrier( ctx, SECTION.x + SECTION.w * 0.55, ky, true, 4.2, 1 );
					write( ctx, 'hole', SECTION.x + SECTION.w * 0.55 + 10, ky, P.c1, small, 'left' );

				}
			} );
			fig.slider( nmEl, 'nm', { label: 'Colour of the light', color: P.c0, map: ( v ) => 400 + 700 * v, unmap: ( n ) => ( n - 400 ) / 700, format: ( v ) => `${ Math.round( 400 + 700 * v ) } nanometres` } );
			return fig;

		}
	},
	{
		id: 'cell-junction',
		title: 'The junction sorts them',
		text: 'Where the thin phosphorus-doped <span class="naz-c3">n-type</span> emitter meets the boron-doped <span class="naz-c1">p-type</span> wafer, electrons and holes have long since crossed and cancelled, leaving a layer about 0.45 micrometres deep of fixed charged atoms, a sheet of positive ones on the emitter’s side and negative ones spread through the wafer, whose <span class="naz-c4">field</span> of some forty thousand volts a centimetre across a built-in 0.93 volts pushes any freed electron that wanders into it up into the emitter and any hole down into the wafer, so that with the cell’s two sides joined by a wire the electrons flow out of the front and round to the back as a current that grows in proportion to the light, while with the sides left open they pile up until the cell holds about 0.66 volts against the junction and no current flows, the field and depth being derived from the documented cell’s doping with one assumed figure and the cell’s current and voltage coming from the single-diode model that matches the panel’s published curves.',
		controls: [ 'segmented', 'slider' ],
		build( container, modeEl, sunEl ) {

			const P = palette(), SEC = BOX(), N = 160, WD = 4.2, HD = 2.6, YJ = CELL.emitter * 1000, L = 2.42, wirePts = new Float32Array( 8 ), gapPts = new Float32Array( 6 ), lowPts = new Float32Array( 6 );
			const c = { x: new Float32Array( N ), y: new Float32Array( N ), hole: new Uint8Array( N ), live: new Uint8Array( N ), age: new Float32Array( N ), out: new Float32Array( N ) };
			const charges = new Charges( 512 ), state = { volts: 0, amps: 0, junction: 0 }, random = seededRandom( 11 );
			const GX = 44, GY = 34, X0 = - 0.1, X1 = WD + 0.1, Y0 = - 0.1, Y1 = HD + 0.1, potential = new Float64Array( GX * GY ), ex = new Float64Array( GX * GY ), ey = new Float64Array( GX * GY );
			const fx = new Float64Array( GX * GY ), fy = new Float64Array( GX * GY ), scratch = new Float64Array( 3 );
			const field = { width: CELL.depletion * 1000, peak: FIELD, scale: 1 };
			let phase = 0, wide = true, spawn = 0;
			const sunText = reading( 'light {0} W/m²', 0 ), jText = reading( 'across the junction {0} V', 2 ), wText = reading( 'depletion layer {0} µm', 2 );
			const iText = reading( 'current {0} A', 2 ), fText = scientific( 'peak field {0} V/cm' ), nText = scientific( '{0} electrons a second' ), vText = reading( '{0} V', 2 );

			/** Lays the fixed charges down for the junction's present depth and finds the field they make on a grid. */
			function lay( f ) {

				cellState( f.params.sun, f.params.mode === 1, state );
				const r = Math.sqrt( Math.max( 0.02, VBI - state.junction ) / VBI );
				field.width = CELL.depletion * 1000 * r;
				field.peak = FIELD * r;
				charges.clear();
				const s = 0.08, rows = Math.max( 2, Math.round( field.width / 0.1 ) ), q = 1e-12;
				for ( let x = - WD; x <= 2 * WD; x += s ) charges.add( x, YJ - 0.012, q, true );
				const per = s * rows;
				for ( let j = 0; j < rows; j ++ ) {

					const y = YJ + field.width * ( j + 0.5 ) / rows;
					for ( let x = - WD + ( j % 2 ) * per / 2; x <= 2 * WD; x += per ) charges.add( x, y, - q, true );

				}

				// the field on the grid, averaged across one spacing of the charges to smooth out each atom's own
				for ( let j = 0; j < GY; j ++ ) for ( let i = 0; i < GX; i ++ ) {

					const x = X0 + ( X1 - X0 ) * i / ( GX - 1 ), y = Y0 + ( Y1 - Y0 ) * j / ( GY - 1 ), k = j * GX + i;
					let sx = 0, sy = 0, sp = 0;
					for ( let m = 0; m < 4; m ++ ) {

						sp += charges.field( x + per * m / 4, y, scratch ) / 4;
						sx += scratch[ 0 ] / 4;
						sy += scratch[ 1 ] / 4;

					}

					potential[ k ] = sp;
					ex[ k ] = sx;
					ey[ k ] = sy;

				}

				// scale so that the middle of the layer has half the peak field, as a layer of even charge does
				let mid = 0;
				const jm = Math.round( ( YJ + field.width / 2 - Y0 ) / ( Y1 - Y0 ) * ( GY - 1 ) );
				for ( let i = 0; i < GX; i ++ ) mid += ey[ jm * GX + i ] / GX;
				field.scale = mid !== 0 ? field.peak / 2 / mid : 0;
				for ( let k = 0; k < GX * GY; k ++ ) {

					fx[ k ] = ex[ k ] * field.scale / FIELD;
					fy[ k ] = ey[ k ] * field.scale / FIELD;

				}

			}

			/** The field at a point, as a fraction of the peak with no bias, by joining the grid's values. */
			const fieldAt = ( x, y, out ) => {

				const u = Math.max( 0, Math.min( GX - 1.001, ( x - X0 ) / ( X1 - X0 ) * ( GX - 1 ) ) ), v = Math.max( 0, Math.min( GY - 1.001, ( y - Y0 ) / ( Y1 - Y0 ) * ( GY - 1 ) ) );
				const i = Math.floor( u ), j = Math.floor( v ), a = u - i, b = v - j, k = j * GX + i;
				out[ 0 ] = ( fx[ k ] * ( 1 - a ) + fx[ k + 1 ] * a ) * ( 1 - b ) + ( fx[ k + GX ] * ( 1 - a ) + fx[ k + GX + 1 ] * a ) * b;
				out[ 1 ] = ( fy[ k ] * ( 1 - a ) + fy[ k + 1 ] * a ) * ( 1 - b ) + ( fy[ k + GX ] * ( 1 - a ) + fy[ k + GX + 1 ] * a ) * b;

			};

			const gauss = () => Math.sqrt( - 2 * Math.log( 1 - random() ) ) * Math.cos( 2 * Math.PI * random() );
			const e = new Float64Array( 2 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.95 : 2.1,
				animated: true,
				fixedStep: 1 / 60,
				label: 'The p-n junction of a solar cell, with its fixed charges and field, electrons and holes freed by light wandering until the field sweeps them apart, and the current that flows when the two sides are joined',
				params: { mode: 1, sun: 1 },
				setup: lay,
				onParam: lay,
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const joined = f.params.mode === 1;
					phase += h * 70 * state.amps / DIODE.light;
					spawn += h * 7 * f.params.sun;
					while ( spawn >= 1 ) {

						spawn -= 1;
						const y = Math.min( HD - 0.03, Math.max( 0.03, - L * Math.log( 1 - random() ) ) ), x = 0.05 + ( WD - 0.1 ) * random();
						let made = 0;
						for ( let i = 0; i < N && made < 2; i ++ ) if ( ! c.live[ i ] ) {

							c.live[ i ] = 1;
							c.hole[ i ] = made;
							c.x[ i ] = x + ( made ? 0.03 : - 0.03 );
							c.y[ i ] = y;
							c.age[ i ] = 0;
							c.out[ i ] = 0;
							made ++;

						}

					}

					const sigma = Math.sqrt( 2 * 0.22 * h ), K = 3.5;
					for ( let i = 0; i < N; i ++ ) {

						if ( ! c.live[ i ] ) continue;
						c.age[ i ] += h;
						if ( c.out[ i ] > 0 ) {

							c.out[ i ] += h;
							if ( c.out[ i ] > 0.4 ) c.live[ i ] = 0;
							continue;

						}

						fieldAt( c.x[ i ], c.y[ i ], e );
						const sign = c.hole[ i ] ? 1 : - 1, inEmitter = c.y[ i ] < YJ;
						c.x[ i ] += sigma * gauss() + sign * K * e[ 0 ] * h;
						c.y[ i ] += sigma * gauss() + sign * K * e[ 1 ] * h;
						if ( ! c.hole[ i ] && inEmitter ) {

							// collected: in the emitter the electrons are at home
							if ( joined ) c.x[ i ] += h * 1.4;
							if ( c.y[ i ] > YJ - 0.02 ) c.y[ i ] = YJ - 0.02;
							if ( joined && c.x[ i ] > WD ) c.out[ i ] = h;
							if ( ! joined && c.age[ i ] > 4 ) {

								c.out[ i ] = h; // it crosses back and meets a hole
								let oldest = - 1;
								for ( let k = 0; k < N; k ++ ) if ( c.live[ k ] && c.hole[ k ] && c.out[ k ] === 0 && c.y[ k ] > YJ && ( oldest < 0 || c.age[ k ] > c.age[ oldest ] ) ) oldest = k;
								if ( oldest >= 0 ) c.out[ oldest ] = h;

							}

						}

						if ( c.hole[ i ] && ! inEmitter && joined && c.y[ i ] > YJ + field.width ) c.y[ i ] += h * 0.35;
						if ( c.hole[ i ] && joined && c.y[ i ] > HD ) c.out[ i ] = h;
						if ( c.y[ i ] > HD ) c.y[ i ] = 2 * HD - c.y[ i ];
						if ( c.y[ i ] < 0.02 ) c.y[ i ] = 0.04 - c.y[ i ];
						if ( c.x[ i ] < 0 ) c.x[ i ] = - c.x[ i ];
						if ( c.x[ i ] > WD && ! ( joined && ! c.hole[ i ] && c.y[ i ] < YJ ) ) c.x[ i ] = 2 * WD - c.x[ i ];
						if ( c.age[ i ] > 16 ) c.out[ i ] = h;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), joined = f.params.mode === 1;
					SEC.x = wide ? W * 0.04 : W * 0.06; SEC.y = fs * 3.2; SEC.w = wide ? W * 0.52 : W * 0.72; SEC.h = SEC.w * HD / WD;
					if ( SEC.h > ( wide ? H - SEC.y - fs * 2.4 : H * 0.42 ) ) {

						SEC.h = wide ? H - SEC.y - fs * 2.4 : H * 0.42;
						SEC.w = SEC.h * WD / HD;

					}

					const sx = SEC.w / WD, sy = SEC.h / HD, X = ( x ) => SEC.x + x * sx, Y = ( y ) => SEC.y + y * sy;

					// the regions
					layer( ctx, SEC, Y( 0 ), Y( YJ ), faded( P.c3, 0.2 ) );
					layer( ctx, SEC, Y( YJ ), Y( YJ + field.width ), faded( P.c4, 0.06 ) );
					layer( ctx, SEC, Y( YJ + field.width ), Y( HD ), faded( P.c1, 0.13 ) );
					layer( ctx, SEC, Y( - CELL.coating * 1000 ), Y( 0 ), '#4A66B8' );
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.lineWidth = 1;
					ctx.strokeRect( SEC.x, SEC.y, SEC.w, SEC.h );
					line( ctx, SEC.x, Y( YJ ), SEC.x + SEC.w, Y( YJ ), faded( P.ink, 0.35 ), 1, DASH );
					// the fixed charges
					const dot = Math.max( 2.2, Math.min( 3.6, sx * 0.03 ) );
					for ( let k = 0; k < charges.count; k ++ ) {

						const x = charges.x[ k ], y = charges.y[ k ];
						if ( x < 0 || x > WD ) continue;
						const px = X( x ), py = Y( y ), ink = faded( P.ink, 0.55 );
						if ( charges.q[ k ] > 0 ) {

							line( ctx, px - dot, py, px + dot, py, ink, 1.3 );
							line( ctx, px, py - dot, px, py + dot, ink, 1.3 );

						} else {

							ctx.strokeStyle = ink;
							ctx.lineWidth = 1;
							ctx.strokeRect( px - dot - 1, py - dot - 1, 2 * dot + 2, 2 * dot + 2 );
							line( ctx, px - dot, py, px + dot, py, ink, 1.3 );

						}

					}

					// the field, as arrows across the layer
					for ( let i = 0; i < 9; i ++ ) {

						const x = WD * ( i + 0.5 ) / 9;
						for ( let j = 0; j < 3; j ++ ) {

							const y = YJ + field.width * ( j + 0.5 ) / 3;
							fieldAt( x, y, e );
							const len = Math.min( 1.2, Math.hypot( e[ 0 ], e[ 1 ] ) ) * field.width * sy / 3 * 1.7;
							if ( len < 3 ) continue;
							const px = X( x ) + sx * 0.12, py = Y( y ) - len / 2;
							ctx.fillStyle = P.c4;
							ctx.beginPath();
							ctx.moveTo( px - 1, py );
							ctx.lineTo( px + 1, py );
							ctx.lineTo( px + 1, py + len - 5 );
							ctx.lineTo( px + 4, py + len - 5 );
							ctx.lineTo( px, py + len );
							ctx.lineTo( px - 4, py + len - 5 );
							ctx.lineTo( px - 1, py + len - 5 );
							ctx.closePath();
							ctx.fill();

						}

					}

					// the carriers
					ctx.save();
					ctx.beginPath();
					ctx.rect( SEC.x, SEC.y, SEC.w + 12, SEC.h );
					ctx.clip();
					for ( let i = 0; i < N; i ++ ) {

						if ( ! c.live[ i ] ) continue;
						const a = smoothstep( 0, 0.2, c.age[ i ] ) * ( c.out[ i ] > 0 ? 1 - c.out[ i ] / 0.4 : 1 );
						carrier( ctx, X( c.x[ i ] ), Y( c.y[ i ] ), c.hole[ i ] === 1, 4, a );

					}

					ctx.restore();

					// the wire round from the front to the back, or the gap where it is open
					const right = SEC.x + SEC.w, wx = right + ( wide ? W * 0.045 : W * 0.1 ), yt = Y( YJ * 0.5 ), yb = Y( HD ) - 6;
					wirePts[ 0 ] = right; wirePts[ 1 ] = yt; wirePts[ 2 ] = wx; wirePts[ 3 ] = yt; wirePts[ 4 ] = wx; wirePts[ 5 ] = yb; wirePts[ 6 ] = right; wirePts[ 7 ] = yb;
					if ( joined ) {

						circuit.wire( ctx, wirePts, P.ink, 2.5 );
						circuit.charge( ctx, wirePts, phase, P.c3, { gap: 16, radius: 3, alpha: smoothstep( 0, 0.05, state.amps / DIODE.light ) } );

					} else {

						const ym = ( yt + yb ) / 2;
						gapPts[ 0 ] = right; gapPts[ 1 ] = yt; gapPts[ 2 ] = wx; gapPts[ 3 ] = yt; gapPts[ 4 ] = wx; gapPts[ 5 ] = ym - 10;
						circuit.wire( ctx, gapPts, P.ink, 2.5 );
						lowPts[ 0 ] = wx; lowPts[ 1 ] = ym + 10; lowPts[ 2 ] = wx; lowPts[ 3 ] = yb; lowPts[ 4 ] = right; lowPts[ 5 ] = yb;
						circuit.wire( ctx, lowPts, P.ink, 2.5 );
						circle( ctx, wx, ym - 10, 3, P.paper, P.ink, 1.5 );
						circle( ctx, wx, ym + 10, 3, P.paper, P.ink, 1.5 );
						write( ctx, vText( state.volts ), wx + 8, ym, P.text, small, 'left' );

					}

					write( ctx, '−', wx + 10, yt, P.text, fs, 'left' );
					write( ctx, '+', wx + 10, yb, P.text, fs, 'left' );
					write( ctx, 'to a finger', right + 4, yt - small * 0.9, P.muted, small, 'left' );
					write( ctx, 'to the rear', right + 4, yb + small * 1.0, P.muted, small, 'left' );

					// names and the key
					write( ctx, 'n-type emitter', SEC.x + 6, Y( YJ * 0.5 ), P.c3, small, 'left' );
					write( ctx, 'p-type wafer, continuing 180 µm down', SEC.x + 6, Y( HD ) - small * 0.9, P.c1, small, 'left' );
					write( ctx, 'field', X( WD ) - 6, Y( YJ + field.width / 2 ), P.c4, small, 'right' );
					const ky = SEC.y - fs * 1.5;
					carrier( ctx, SEC.x + 6, ky, false, 4, 1 );
					write( ctx, 'electron', SEC.x + 16, ky, P.c3, small, 'left' );
					carrier( ctx, SEC.x + SEC.w * 0.3, ky, true, 4, 1 );
					write( ctx, 'hole', SEC.x + SEC.w * 0.3 + 10, ky, P.c1, small, 'left' );
					write( ctx, '+ −  fixed charged atoms', SEC.x + SEC.w * 0.52, ky, P.muted, small, 'left' );
					const bx = SEC.x + SEC.w - sx - small * 3;
					line( ctx, bx, SEC.y + SEC.h + 10, bx + sx, SEC.y + SEC.h + 10, P.ink, 2 );
					write( ctx, '1 µm', bx + sx + 8, SEC.y + SEC.h + 10, P.muted, small, 'left' );

					// the readings
					const rx = wide ? W * 0.84 : W / 2, ry = wide ? SEC.y + fs * 0.6 : SEC.y + SEC.h + fs * 2.6, gap = wide ? fs * 1.75 : fs * 1.45, rs = wide ? fs : small;
					write( ctx, sunText( 1000 * f.params.sun ), rx, ry, P.c0, rs );
					write( ctx, jText( state.junction ), rx, ry + gap, P.text, rs );
					write( ctx, 'built in 0.93 V', rx, ry + 2 * gap, P.muted, rs );
					write( ctx, wText( field.width ), rx, ry + 3 * gap, P.text, rs );
					write( ctx, fText( field.peak ), rx, ry + 4 * gap, P.c4, rs );
					write( ctx, iText( state.amps ), rx, ry + 5 * gap, P.c3, rs );
					write( ctx, nText( state.amps / CHARGE ), rx, ry + 6 * gap, P.c3, rs );

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'Sides left open', 'Sides joined by a wire' ], { label: 'How the two sides of the cell are connected' } );
			fig.slider( sunEl, 'sun', { label: 'Light on the cell', color: P.c0, format: ( v ) => `${ Math.round( 1000 * v ) } watts a square metre` } );
			return fig;

		}
	},
	{
		id: 'cell-energy',
		title: 'Where the light goes',
		text: 'Following the energy of light of one colour shows where a cell’s efficiency goes, for a photon with less than the band gap’s 1.12 electronvolts passes straight through, one with more gives up everything above the gap as <span class="naz-c1">heat</span>, of the 1.12 that is left the electron delivers only the cell’s 0.66 volts because of <span class="naz-c4">recombination</span> and only 0.54 at the point of most power, and some light never reaches the silicon past the 4 percent of the face covered in metal or passes through the wafer unabsorbed, so that near-infrared light close to the gap is turned into <span class="naz-c2">electricity</span> best while sunlight, which mixes every colour, gives about 20.5 percent in the cell and 18.33 percent from the whole panel against a practical limit of 29.4 percent for any single silicon junction, where the colour’s share is an upper bound that leaves out reflection and assumes every freed electron is collected.',
		controls: [ 'slider' ],
		build( container, nmEl ) {

			const P = palette(), CH = BOX(), LAD = BOX(), BAR = BOX(), LOWNM = 400, HIGHNM = 1200, CURVE = 161, curve = new Float32Array( CURVE ), parts = new Float32Array( 6 );
			/**
			 * Shares of the light of one colour, in order: metal, not absorbed, heat, recombination, working point, electricity.
			 *
			 * @param {number} nm
			 * @param {Float32Array} out
			 * @return {Float32Array}
			 */
			const share = ( nm, out ) => {

				const E = HC / nm;
				out[ 0 ] = SHADE;
				if ( E < GAP ) {

					out[ 1 ] = 1 - SHADE;
					out[ 2 ] = out[ 3 ] = out[ 4 ] = out[ 5 ] = 0;
					return out;

				}

				const f = absorbedFraction( nm ), used = ( 1 - SHADE ) * f;
				out[ 1 ] = ( 1 - SHADE ) * ( 1 - f );
				out[ 2 ] = used * ( E - GAP ) / E;
				out[ 3 ] = used * ( GAP - VOC ) / E;
				out[ 4 ] = used * ( VOC - VMP ) / E;
				out[ 5 ] = used * VMP / E;
				return out;

			};

			for ( let i = 0; i < CURVE; i ++ ) curve[ i ] = share( LOWNM + ( HIGHNM - LOWNM ) * i / ( CURVE - 1 ), parts )[ 5 ];
			const NAMES = [ 'covered by metal', 'not absorbed', 'heat', 'recombination', 'working point', 'electricity' ];
			const COLORS = [ faded( P.ink, 0.45 ), faded( P.ink, 0.2 ), P.c1, P.c4, P.c5, P.c2 ];
			const shareText = NAMES.map( ( n ) => reading( `${ n } {0} %`, 0 ) ), eText = reading( 'photon {0} eV', 2 ), whereText = reading( 'where light of {0} nm goes, {1} % of it into electricity', 0, 1 );
			const EV = [ '0 eV', '1 eV', '2 eV', '3 eV' ], refs = [[ 29.4, 'silicon limit 29.4 %', P.text ], [ 20.5, 'cell in sunlight 20.5 %', P.c2 ], [ 18.33, 'panel in sunlight 18.33 %', P.c2 ]];
			const across = [ 400, 600, 800, 1000, 1200 ].map( ( v ) => [ ( v - LOWNM ) / ( HIGHNM - LOWNM ), String( v ) ] ), up = [ 0, 10, 20, 30, 40 ].map( ( v ) => [ v / 45, String( v ) ] );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.78 : 1.55,
				label: 'How the energy of light of a chosen colour is shared out in a solar cell between heat, recombination and electricity, beside the cell’s and the panel’s efficiencies for sunlight and the silicon limit',
				params: { nm: 900 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), nm = f.params.nm, E = HC / nm, color = lightColor( nm );
					share( nm, parts );
					CH.x = wide ? W * 0.08 : W * 0.13; CH.y = fs * 2.6; CH.w = wide ? W * 0.44 : W * 0.8; CH.h = wide ? H * 0.46 : H * 0.3;
					LAD.x = wide ? W * 0.68 : W * 0.3; LAD.y = wide ? CH.y : CH.y + CH.h + fs * 4.4; LAD.w = wide ? W * 0.07 : W * 0.14; LAD.h = wide ? CH.h + fs * 1.8 : H * 0.24;
					BAR.x = W * 0.06; BAR.w = W * 0.88; BAR.y = wide ? H - fs * 6.2 : H - fs * 8.2; BAR.h = fs * 1.4;

					// the share turned into electricity for each colour
					axes( ctx, CH, across, up, 'wavelength, nm', 'turned into electricity, %', small );
					const CX = ( v ) => CH.x + CH.w * ( v - LOWNM ) / ( HIGHNM - LOWNM ), CY = ( p ) => CH.y + CH.h * ( 1 - p / 45 );
					for ( let v = LOWNM; v < HIGHNM; v += 5 ) {

						ctx.fillStyle = lightColor( v + 2.5 );
						ctx.fillRect( CX( v ), CH.y + CH.h + 1, CX( v + 5 ) - CX( v ) + 0.5, 4 );

					}

					ctx.fillStyle = faded( P.ink, 0.05 );
					ctx.fillRect( CH.x, CY( 29.4 ), CH.w, CY( 20.5 ) - CY( 29.4 ) );
					for ( let i = 0; i < refs.length; i ++ ) {

						const [ p, text, col ] = refs[ i ];
						line( ctx, CH.x, CY( p ), CH.x + CH.w, CY( p ), faded( col, 0.6 ), 1, DASH );
						write( ctx, text, i === 0 ? CH.x + 6 : CX( 650 ), CY( p ) + ( i === 2 ? small * 0.9 : - small * 0.8 ), col, small, 'left' );

					}

					ctx.beginPath();
					for ( let i = 0; i < CURVE; i ++ ) {

						const x = CX( LOWNM + ( HIGHNM - LOWNM ) * i / ( CURVE - 1 ) ), y = CY( 100 * curve[ i ] );
						i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

					}

					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					const gx = CX( HC / GAP );
					line( ctx, gx, CH.y, gx, CH.y + CH.h, faded( P.ink, 0.4 ), 1, DASH );
					write( ctx, 'band gap', gx + 4, CH.y + small * 0.6, P.muted, small, 'left' );
					const mx = CX( nm );
					line( ctx, mx, CH.y, mx, CH.y + CH.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, mx, CY( 100 * parts[ 5 ] ), 6, color, P.paper, 2 );

					// one photon's energy, as a ladder up from nothing
					const EMAX = 3.2, LY = ( v ) => LAD.y + LAD.h * ( 1 - v / EMAX );
					write( ctx, 'one photon', LAD.x + LAD.w / 2, LAD.y - fs * 1.1, P.muted, small );
					const seg = ( v0, v1, col ) => {

						if ( v1 <= v0 ) return;
						ctx.fillStyle = col;
						ctx.fillRect( LAD.x, LY( v1 ), LAD.w, LY( v0 ) - LY( v1 ) );

					};

					if ( E < GAP ) {

						seg( 0, E, faded( P.ink, 0.2 ) );
						write( ctx, 'too little energy,', LAD.x + LAD.w + 8, LY( E / 2 ) - small * 0.6, P.text, small, 'left' );
						write( ctx, 'passes through', LAD.x + LAD.w + 8, LY( E / 2 ) + small * 0.6, P.text, small, 'left' );

					} else {

						seg( 0, VMP, P.c2 );
						seg( VMP, VOC, P.c5 );
						seg( VOC, GAP, P.c4 );
						seg( GAP, E, P.c1 );
						const tag = ( v0, v1, text, col ) => {

							if ( LY( v0 ) - LY( v1 ) < 4 ) return;
							write( ctx, text, LAD.x + LAD.w + 8, ( LY( v0 ) + LY( v1 ) ) / 2, col, small, 'left' );

						};

						tag( GAP, E, 'heat', P.c1 );
						tag( VOC, GAP, 'recombination', P.c4 );
						tag( 0, VMP, 'electricity 0.54 eV', P.c2 );

					}

					ctx.strokeStyle = faded( P.ink, 0.6 );
					ctx.lineWidth = 1;
					ctx.strokeRect( LAD.x, LY( E ), LAD.w, LY( 0 ) - LY( E ) );
					line( ctx, LAD.x - 10, LY( GAP ), LAD.x + LAD.w + 4, LY( GAP ), P.ink, 1.2, DASH );
					write( ctx, 'gap 1.12', LAD.x - 12, LY( GAP ), P.muted, small, 'right' );
					write( ctx, eText( E ), LAD.x + LAD.w / 2, Math.min( LY( E ), LY( GAP ) ) - small * 0.9, color, small );
					const ey = Math.min( LY( E ), LY( GAP ) ) - small * 0.9;
					for ( let v = 0; v < 4; v ++ ) if ( v !== 1 && Math.abs( LY( v ) - ey ) > small * 1.2 ) write( ctx, EV[ v ], LAD.x - 12, LY( v ), P.muted, small, 'right' );

					// where all the light of this colour goes
					write( ctx, whereText( nm, 100 * parts[ 5 ] ), BAR.x, BAR.y - fs * 0.9, color, small, 'left' );
					let x = BAR.x;
					for ( let i = 0; i < 6; i ++ ) {

						const w = BAR.w * parts[ i ];
						if ( w <= 0 ) continue;
						ctx.fillStyle = COLORS[ i ];
						ctx.fillRect( x, BAR.y, w, BAR.h );
						x += w;

					}

					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.strokeRect( BAR.x, BAR.y, BAR.w, BAR.h );
					for ( let i = 0; i < 6; i ++ ) {

						const n = wide ? 3 : 2, cx = BAR.x + BAR.w * ( i % n ) / n, cy = BAR.y + BAR.h + fs * ( 1.3 + 1.4 * Math.floor( i / n ) );
						ctx.fillStyle = COLORS[ i ];
						ctx.fillRect( cx, cy - 5, 10, 10 );
						write( ctx, shareText[ i ]( 100 * parts[ i ] ), cx + 16, cy, i === 5 ? P.c2 : P.text, small, 'left' );

					}

				}
			} );
			fig.slider( nmEl, 'nm', { label: 'Colour of the light', color: P.c0, map: ( v ) => LOWNM + ( HIGHNM - LOWNM ) * v, unmap: ( n ) => ( n - LOWNM ) / ( HIGHNM - LOWNM ), format: ( v ) => `${ Math.round( LOWNM + ( HIGHNM - LOWNM ) * v ) } nanometres` } );
			return fig;

		}
	}
];
