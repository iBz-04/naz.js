/**
 * Machine parts modelled from their working proportions, in millimetres: pistons with ring
 * grooves and pin bosses, I-beam connecting rods with bolted caps, counterweighted crankshafts.
 * Every part is a closed solid, so it can be shaded, outlined and cut open with a section.
 *
 * Axes shared by all engine parts: the cylinder runs along +Y, the crankshaft along Z and
 * the piston's thrust faces look along X.
 *
 * @module explain/parts
 */

import { BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Path, Shape, TorusGeometry, Vector2 } from 'naz.js';
import { mergeGeometries, mergeVertices } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { gearOutline } from './shapes.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// --- construction helpers --------------------------------------------------

/**
 * Welds a raw primitive and gives it smooth normals that break at creases, so curved walls
 * shade as curves while machined corners stay sharp.
 *
 * @param {BufferGeometry} g
 * @param {number} [crease=40] - Degrees.
 * @return {BufferGeometry}
 */
export function finish( g, crease = 40 ) {

	if ( g.attributes.uv ) g.deleteAttribute( 'uv' );
	if ( g.attributes.normal ) g.deleteAttribute( 'normal' );
	const welded = mergeVertices( g, 1e-3 );
	g.dispose();
	const out = welded.toNonIndexed();
	welded.dispose();
	creaseNormals( out, Math.cos( crease * DEG ) );
	out.userData.creased = true; // outlines follow these normals instead of smoothing the part again
	return out;

}

/**
 * Vertex normals for a triangle soup: each corner averages the faces around its vertex that
 * lie within the crease angle of its own face, weighted by area so that the thin slivers a
 * triangulated cap is full of cannot tilt the shading of the flat face they belong to.
 */
function creaseNormals( g, cosCrease ) {

	const p = g.attributes.position.array, count = p.length / 9;
	const face = new Float32Array( count * 3 ), unit = new Float32Array( count * 3 ), around = new Map();
	for ( let f = 0; f < count; f ++ ) {

		const o = f * 9;
		const ax = p[ o + 3 ] - p[ o ], ay = p[ o + 4 ] - p[ o + 1 ], az = p[ o + 5 ] - p[ o + 2 ];
		const bx = p[ o + 6 ] - p[ o ], by = p[ o + 7 ] - p[ o + 1 ], bz = p[ o + 8 ] - p[ o + 2 ];
		const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot( nx, ny, nz );
		face[ f * 3 ] = nx;
		face[ f * 3 + 1 ] = ny;
		face[ f * 3 + 2 ] = nz;
		if ( l > 1e-12 ) {

			unit[ f * 3 ] = nx / l;
			unit[ f * 3 + 1 ] = ny / l;
			unit[ f * 3 + 2 ] = nz / l;

		}

		for ( let c = 0; c < 3; c ++ ) {

			const k = `${ Math.round( p[ o + c * 3 ] * 1e3 ) },${ Math.round( p[ o + c * 3 + 1 ] * 1e3 ) },${ Math.round( p[ o + c * 3 + 2 ] * 1e3 ) }`;
			let corners = around.get( k );
			if ( corners === undefined ) around.set( k, corners = [] );
			corners.push( f * 3 + c );

		}

	}

	const normal = new Float32Array( p.length );
	for ( const corners of around.values() ) {

		for ( const corner of corners ) {

			const f = ( corner - corner % 3 ) / 3, ux = unit[ f * 3 ], uy = unit[ f * 3 + 1 ], uz = unit[ f * 3 + 2 ];
			let x = 0, y = 0, z = 0;
			for ( const other of corners ) {

				const h = ( other - other % 3 ) / 3;
				if ( ux * unit[ h * 3 ] + uy * unit[ h * 3 + 1 ] + uz * unit[ h * 3 + 2 ] < cosCrease ) continue;
				x += face[ h * 3 ];
				y += face[ h * 3 + 1 ];
				z += face[ h * 3 + 2 ];

			}

			const l = Math.hypot( x, y, z );
			normal[ corner * 3 ] = l > 0 ? x / l : ux;
			normal[ corner * 3 + 1 ] = l > 0 ? y / l : uy;
			normal[ corner * 3 + 2 ] = l > 0 ? z / l : uz;

		}

	}

	g.setAttribute( 'normal', new Float32BufferAttribute( normal, 3 ) );

}

/**
 * Solid of revolution about the Y axis from a profile of [ radius, y ] pairs. List a closed
 * profile counter-clockwise (up the outer wall, down the inner one) so faces look outward.
 *
 * @param {Array<Array<number>>} profile
 * @param {number} [segments=72]
 * @return {BufferGeometry}
 */
export function revolve( profile, segments = 72 ) {

	return finish( new LatheGeometry( profile.map( ( [ r, y ] ) => new Vector2( r, y ) ), segments ) );

}

/**
 * Extrudes a shape drawn in the XY plane along Z, centred on z = 0, with an optional
 * chamfer on both rims that stays inside the drawn outline.
 *
 * @param {Shape} shape
 * @param {number} depth
 * @param {Object} [o]
 * @param {number} [o.chamfer=0]
 * @param {number} [o.curveSegments=32]
 * @return {BufferGeometry}
 */
export function extrude( shape, depth, { chamfer = 0, curveSegments = 32 } = {} ) {

	const inner = depth - 2 * chamfer;
	const g = new ExtrudeGeometry( shape, chamfer > 0 ?
		{ depth: inner, bevelEnabled: true, bevelThickness: chamfer, bevelSize: chamfer, bevelOffset: - chamfer, bevelSegments: 1, curveSegments } :
		{ depth, bevelEnabled: false, curveSegments } );
	g.translate( 0, 0, - inner / 2 );
	return finish( g );

}

/**
 * Annular sector in the XY plane, from angle `a0` to `a1`: the outline of a ring segment such as a bearing shell.
 *
 * @param {number} rInner
 * @param {number} rOuter
 * @param {number} a0 - Radians.
 * @param {number} a1
 * @return {Shape}
 */
export function sector( rInner, rOuter, a0, a1 ) {

	const s = new Shape();
	s.absarc( 0, 0, rOuter, a0, a1, false );
	s.absarc( 0, 0, rInner, a1, a0, true );
	s.closePath();
	return s;

}

/**
 * A circular hole for a shape.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @return {Path}
 */
export function circlePath( x, y, r ) {

	const p = new Path();
	p.absarc( x, y, r, 0, TAU, true );
	return p;

}

/** Appends the segments of a polyline sampled from `at( t )`, t in [ 0, 1 ], to `out`. */
function inkCurve( out, at, n = 48, closed = true ) {

	const last = closed ? n : n - 1;
	for ( let i = 0; i < last; i ++ ) {

		const a = at( i / ( closed ? n : n - 1 ) ), b = at( ( i + 1 ) / ( closed ? n : n - 1 ) );
		out.push( a[ 0 ], a[ 1 ], a[ 2 ], b[ 0 ], b[ 1 ], b[ 2 ] );

	}

}

function inkCircleXY( out, x, y, z, r, n = 48 ) {

	inkCurve( out, ( t ) => [ x + r * Math.cos( t * TAU ), y + r * Math.sin( t * TAU ), z ], n );

}

/**
 * Merges solids into one part and attaches the ink lines drawn where they meet.
 *
 * @param {Array<BufferGeometry>} pieces - Solids made with `revolve`, `extrude` or `finish`.
 * @param {Array<number>} [ink] - Extra line segments, as endpoint coordinates.
 * @param {boolean} [seams=false] - The pieces are laid face to face and share corners: leave their joints out of the outline.
 * @return {BufferGeometry}
 */
export function assemble( pieces, ink = [], seams = false ) {

	const g = pieces.length === 1 ? pieces[ 0 ] : mergeGeometries( pieces );
	if ( pieces.length > 1 ) for ( const p of pieces ) p.dispose();
	g.userData.creased = true;
	if ( ink.length > 0 ) g.userData.ink = new Float32Array( ink );
	if ( seams ) g.userData.seams = true; // pieces laid face to face: the outline skips their joints
	return g;

}

// --- kinematics ------------------------------------------------------------

/**
 * Exact crank and slider positions for a crank turned by `angle` about +Z from top dead centre.
 *
 * @param {number} angle - Radians.
 * @param {number} throw_ - Crank radius.
 * @param {number} rod - Connecting rod length, centre to centre.
 * @param {Object} [out]
 * @return {{x: number, y: number, pin: number, lean: number}} Crank pin position, wrist pin height
 *     above the crank axis and the rod's rotation about Z.
 */
export function crankSlider( angle, throw_, rod, out = {} ) {

	const s = Math.sin( angle ), c = Math.cos( angle );
	out.x = - throw_ * s;
	out.y = throw_ * c;
	out.pin = throw_ * c + Math.sqrt( rod * rod - throw_ * throw_ * s * s );
	out.lean = - Math.asin( throw_ * s / rod );
	return out;

}

// --- piston ----------------------------------------------------------------

/**
 * A slipper piston, origin at the wrist pin centre with the pin along Z: crown, ring belt
 * with three grooves, two thrust skirts, and flat walls carrying the pin bosses.
 *
 * @param {Object} [o]
 * @param {number} [o.bore=86]
 * @param {number} [o.clearance=0.2] - Radial gap to the cylinder wall.
 * @return {BufferGeometry} Also carries `userData.rings` (groove centre heights and heights)
 *     and `userData.pin` (pin radius and half length).
 */
export function pistonGeometry( { bore = 86, clearance = 0.2 } = {} ) {

	const k = bore / 86;
	const R = bore / 2 - clearance;
	const top = 36 * k, belt = 15 * k, skirt = - 16 * k, depth = 3.3 * k;
	const pin = 10.5 * k, chord = 27 * k, wall = 5 * k, shell = 3.5 * k;
	// groove bottom / top heights: oil ring, second ring, top ring
	const grooves = [[ 19, 22 ], [ 24.6, 26 ], [ 29.4, 30.8 ]].map( ( [ a, b ] ) => [ a * k, b * k ] );

	// crown and ring belt, turned on a lathe: underside, inner wall, belt floor, grooved outer wall, crown
	const profile = [[ 0, 28.5 * k ], [ 29 * k, 28.5 * k ], [ 36 * k, 23.5 * k ], [ 36 * k, belt ], [ R, belt ]];
	for ( const [ a, b ] of grooves ) profile.push( [ R, a ], [ R - depth, a ], [ R - depth, b ], [ R, b ] );
	profile.push( [ R, top - 1 * k ], [ R - 1 * k, top ], [ 37.5 * k, top ], [ 36 * k, top - 1.1 * k ], [ 0, top - 1.1 * k ] );
	const pieces = [ revolve( profile, 72 ) ];
	const ink = [];

	// thrust skirts: arcs of the bore circle between the two flat walls, seen in plan and extruded down
	const alpha = Math.asin( chord / R );
	for ( const side of [ 0, Math.PI ] ) {

		const g = extrude( sector( R - shell, R, side - alpha, side + alpha ), belt - skirt, { curveSegments: 48 } );
		g.rotateX( - Math.PI / 2 ).translate( 0, ( belt + skirt ) / 2, 0 );
		pieces.push( g );

	}

	// flat walls with the pin bore, and the bosses that carry the pin inside them
	const xc = Math.sqrt( R * R - chord * chord );
	for ( const side of [ 1, - 1 ] ) {

		const s = new Shape();
		s.moveTo( - xc, skirt );
		s.lineTo( xc, skirt );
		s.lineTo( xc, belt );
		s.lineTo( - xc, belt );
		s.closePath();
		s.holes.push( circlePath( 0, 0, pin ) );
		const w = extrude( s, wall );
		w.translate( 0, 0, side * ( chord - wall / 2 ) );
		pieces.push( w );

		const b = new Shape();
		b.absarc( 0, 0, 16 * k, 0, TAU, false );
		b.holes.push( circlePath( 0, 0, pin ) );
		const boss = extrude( b, 9 * k );
		boss.translate( 0, 0, side * ( chord - wall - 4.5 * k ) );
		pieces.push( boss );
		inkCircleXY( ink, 0, 0, side * ( chord - wall ), 16 * k );

	}

	const g = assemble( pieces, ink );
	g.userData.rings = grooves.map( ( [ a, b ] ) => ( { y: ( a + b ) / 2, height: b - a } ) );
	g.userData.pin = { radius: pin, half: chord - 1.6 * k };
	return g;

}

/**
 * A split piston ring, centred on the origin with its axis along Y and its gap at +X.
 *
 * @param {Object} [o]
 * @param {number} [o.bore=86]
 * @param {number} [o.height=1.3]
 * @param {number} [o.radial=3.1] - Wall thickness of the ring.
 * @param {number} [o.gap=1.2] - End gap in degrees.
 * @return {BufferGeometry}
 */
export function pistonRingGeometry( { bore = 86, height = 1.3, radial = 3.1, gap = 1.2 } = {} ) {

	const g = extrude( sector( bore / 2 - radial, bore / 2, gap * DEG / 2, TAU - gap * DEG / 2 ), height, { curveSegments: 72 } );
	return g.rotateX( - Math.PI / 2 );

}

/**
 * The hollow wrist pin, centred on the origin along Z.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=10.5]
 * @param {number} [o.half=25.4] - Half length.
 * @return {BufferGeometry}
 */
export function wristPinGeometry( { radius = 10.5, half = 25.4 } = {} ) {

	const ri = radius * 0.6, c = 0.7;
	const g = revolve( [[ ri, - half ], [ radius - c, - half ], [ radius, - half + c ], [ radius, half - c ], [ radius - c, half ], [ ri, half ], [ ri, - half ]], 48 );
	return g.rotateX( Math.PI / 2 );

}

/**
 * A wire circlip that holds the wrist pin, lying in the XY plane with its gap at the bottom.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=10.3]
 * @param {number} [o.wire=0.8]
 * @return {BufferGeometry}
 */
export function circlipGeometry( { radius = 10.3, wire = 0.8 } = {} ) {

	const g = new TorusGeometry( radius, wire, 8, 48, 300 * DEG );
	g.rotateZ( - 60 * DEG ); // centre the 60 degree gap on -Y
	return finish( g, 60 );

}

// --- connecting rod ----------------------------------------------------------

/**
 * A forged I-beam connecting rod split at the big end. Origin at the big-end centre, the
 * small end at ( 0, length ), bores along Z.
 *
 * @param {Object} [o]
 * @param {number} [o.length=142] - Centre to centre.
 * @param {number} [o.bigBore=24] - Big-end bore radius (the crank pin radius).
 * @param {number} [o.smallBore=10.5] - Small-end bore radius (the wrist pin radius).
 * @param {number} [o.thickness=24]
 * @return {{rod: BufferGeometry, cap: BufferGeometry, bolts: BufferGeometry}}
 */
export function connectingRodGeometry( { length = 142, bigBore = 24, smallBore = 10.5, thickness = 24 } = {} ) {

	const L = length, rb = bigBore, lug = rb + 15.5, seat = 14, inner = rb + 4;
	const ro = smallBore + 6.5, ws = 10, a0 = 40 * DEG;
	const ex = ro * Math.cos( a0 ), ey = L - ro * Math.sin( a0 );

	// upper half: bolt lugs, shoulders, tapering beam and the small-end eye
	const s = new Shape();
	s.moveTo( rb, 0 );
	s.lineTo( lug, 0 );
	s.lineTo( lug, seat - 1.5 );
	s.lineTo( lug - 1.5, seat );
	s.lineTo( inner, seat );
	s.bezierCurveTo( inner, seat + 14, 17, 36, 15, 54 );
	s.lineTo( ws, L - 27 );
	s.quadraticCurveTo( ws, L - 16, ex, ey );
	s.absarc( 0, L, ro, - a0, Math.PI + a0, false );
	s.quadraticCurveTo( - ws, L - 16, - ws, L - 27 );
	s.lineTo( - 15, 54 );
	s.bezierCurveTo( - 17, 36, - inner, seat + 14, - inner, seat );
	s.lineTo( - lug + 1.5, seat );
	s.lineTo( - lug, seat - 1.5 );
	s.lineTo( - lug, 0 );
	s.lineTo( - rb, 0 );
	s.absarc( 0, 0, rb, Math.PI, 0, true );
	s.holes.push( circlePath( 0, L, smallBore ) );

	// the pocket that makes the beam an I-section, cut through and backed by a thin web
	const y0 = 62, y1 = L - 33, w0 = 6.5, w1 = 4.8, web = 7;
	const pocket = new Path();
	pocket.moveTo( w0, y0 );
	pocket.lineTo( w1, y1 );
	pocket.absarc( 0, y1, w1, 0, Math.PI, false );
	pocket.lineTo( - w0, y0 );
	pocket.absarc( 0, y0, w0, Math.PI, TAU, false );
	s.holes.push( pocket );

	const floor = new Shape();
	floor.moveTo( - 8.5, y0 - 9 );
	floor.lineTo( 8.5, y0 - 9 );
	floor.lineTo( 8.5, y1 + 6.5 );
	floor.lineTo( - 8.5, y1 + 6.5 );
	floor.closePath();

	const ink = [];
	const outline = pocket.getPoints( 16 );
	for ( const z of [ web / 2, - web / 2 ] ) {

		for ( let i = 0; i < outline.length; i ++ ) {

			const a = outline[ i ], b = outline[ ( i + 1 ) % outline.length ];
			ink.push( a.x, a.y, z, b.x, b.y, z );

		}

	}

	const rod = assemble( [ extrude( s, thickness, { chamfer: 1 } ), extrude( floor, web ) ], ink );

	// cap: the lower half of the big end
	const drop = rb + 9.5;
	const c = new Shape();
	c.moveTo( rb, 0 );
	c.lineTo( lug, 0 );
	c.lineTo( lug, - seat + 1.5 );
	c.lineTo( lug - 1.5, - seat );
	c.lineTo( inner, - seat );
	c.bezierCurveTo( inner, - seat - 12, 16, - drop, 0, - drop );
	c.bezierCurveTo( - 16, - drop, - inner, - seat - 12, - inner, - seat );
	c.lineTo( - lug + 1.5, - seat );
	c.lineTo( - lug, - seat + 1.5 );
	c.lineTo( - lug, 0 );
	c.lineTo( - rb, 0 );
	c.absarc( 0, 0, rb, Math.PI, TAU, false );
	const cap = extrude( c, thickness, { chamfer: 1 } );

	// bolts: a flanged hex head under each cap lug and a nut on each rod shoulder
	const bx = ( inner + lug - 1.5 ) / 2;
	const pieces = [];
	for ( const side of [ 1, - 1 ] ) {

		pieces.push( finish( new CylinderGeometry( 5.6, 5.6, 1.2, 24 ).translate( side * bx, - seat - 0.6, 0 ) ) );
		pieces.push( finish( new CylinderGeometry( 4.6, 4.6, 4.2, 6 ).translate( side * bx, - seat - 3.3, 0 ) ) );
		pieces.push( finish( new CylinderGeometry( 4.6, 4.6, 4.6, 6 ).translate( side * bx, seat + 2.3, 0 ) ) );
		pieces.push( finish( new CylinderGeometry( 2.8, 2.8, 2, 16 ).translate( side * bx, seat + 5.6, 0 ) ) );

	}

	return { rod, cap, bolts: assemble( pieces ) };

}

// --- crankshaft --------------------------------------------------------------

/**
 * One crank web with its counterweight, in the XY plane: the main journal passes through the
 * origin and the crank pin through ( 0, throw ).
 *
 * @param {Object} [o]
 * @param {number} [o.throw=43]
 * @param {number} [o.thickness=20]
 * @param {number} [o.counterweight=74] - Outer radius of the counterweight.
 * @return {BufferGeometry}
 */
export function crankWebGeometry( { throw: t = 43, thickness = 20, counterweight = 74 } = {} ) {

	const a = 31, Rc = counterweight, e = 20 * DEG, f0 = 207 * DEG, f1 = 333 * DEG;
	const s = new Shape();
	s.absarc( 0, t, a, - e, Math.PI + e, false );
	s.lineTo( - 34, 8 );
	s.quadraticCurveTo( - 37, - 7, - 50, - 17 );
	s.lineTo( Rc * Math.cos( f0 ), Rc * Math.sin( f0 ) );
	s.absarc( 0, 0, Rc, f0, f1, false );
	s.lineTo( 50, - 17 );
	s.quadraticCurveTo( 37, - 7, 34, 8 );
	s.closePath();
	return extrude( s, thickness, { chamfer: 1.6, curveSegments: 40 } );

}

/** A journal along Z with a fillet flaring into the webs at both ends. */
function journal( radius, length, flare = 2.6 ) {

	const h = length / 2, r = radius, f = flare;
	const g = revolve( [
		[ 0, - h ], [ r + f, - h ], [ r + f * 0.35, - h + f * 0.3 ], [ r, - h + f ],
		[ r, h - f ], [ r + f * 0.35, h - f * 0.3 ], [ r + f, h ], [ 0, h ]
	], 64 );
	return g.rotateX( Math.PI / 2 );

}

/**
 * A crankshaft along Z, centred on the origin, in separate geometries so its regions can be
 * coloured apart. An inline four gets the usual flat-plane layout with the outer pins up, and
 * other counts get the pin spacing that makes a four-stroke fire evenly.
 *
 * @param {Object} [o]
 * @param {number} [o.cylinders=4]
 * @param {number} [o.pitch=104] - Distance between cylinder centres.
 * @param {number} [o.throw=43]
 * @param {number} [o.main=27] - Main journal radius.
 * @param {number} [o.pin=24] - Crank pin radius.
 * @param {number} [o.pinLength=30]
 * @param {number} [o.web=20] - Web thickness.
 * @param {boolean} [o.flange=true] - Give the rear end a flywheel flange.
 * @return {{mains: BufferGeometry, pins: BufferGeometry, webs: BufferGeometry, ends: BufferGeometry, phases: Array<number>, centres: Array<number>}}
 */
export function crankshaftGeometry( { cylinders = 4, pitch = 104, throw: t = 43, main = 27, pin = 24, pinLength = 30, web = 20, flange: flanged = true } = {} ) {

	const mainLength = pitch - pinLength - 2 * web;
	const phases = [], centres = [];
	for ( let i = 0; i < cylinders; i ++ ) {

		// a four-stroke fires each cylinder once in two turns, so evenly spaced firings put the pins two turns apart divided
		// by the cylinder count: in line for a twin, 120 degrees apart for a triple; a four uses the usual flat-plane layout
		phases.push( cylinders === 4 ? ( i === 1 || i === 2 ? Math.PI : 0 ) : ( ( - i * 2 * TAU / cylinders ) % TAU + TAU ) % TAU );
		centres.push( ( i - ( cylinders - 1 ) / 2 ) * pitch );

	}

	const mains = [], pins = [], webs = [];
	for ( let i = 0; i <= cylinders; i ++ ) mains.push( journal( main, mainLength ).translate( 0, 0, ( i - cylinders / 2 ) * pitch ) );
	for ( let i = 0; i < cylinders; i ++ ) {

		pins.push( journal( pin, pinLength ).translate( 0, t, 0 ).rotateZ( phases[ i ] ).translate( 0, 0, centres[ i ] ) );
		for ( const side of [ 1, - 1 ] ) {

			webs.push( crankWebGeometry( { throw: t, thickness: web } ).rotateZ( phases[ i ] ).translate( 0, 0, centres[ i ] + side * ( pinLength + web ) / 2 ) );

		}

	}

	// rear flange for the flywheel and a stepped nose for the timing drive
	const z1 = cylinders / 2 * pitch + mainLength / 2, ends = [];
	const flange = new Shape();
	flange.absarc( 0, 0, 41, 0, TAU, false );
	for ( let i = 0; i < 6; i ++ ) flange.holes.push( circlePath( 30 * Math.cos( i * TAU / 6 ), 30 * Math.sin( i * TAU / 6 ), 4.2 ) );
	if ( flanged ) ends.push( extrude( flange, 13, { chamfer: 1 } ).translate( 0, 0, - z1 - 6.5 ) );
	else ends.push( revolve( [[ 0, - 14 ], [ 19.5, - 14 ], [ 21, - 12.5 ], [ 21, 0 ], [ 0, 0 ]], 48 ).rotateX( Math.PI / 2 ).translate( 0, 0, - z1 ) );
	ends.push( revolve( [[ 0, 0 ], [ 21, 0 ], [ 21, 20 ], [ 17, 20 ], [ 17, 58 ], [ 15.5, 60 ], [ 0, 60 ]], 48 ).rotateX( Math.PI / 2 ).translate( 0, 0, z1 ) );

	return { mains: assemble( mains ), pins: assemble( pins ), webs: assemble( webs ), ends: assemble( ends ), phases, centres };

}

// --- valve train -------------------------------------------------------------

/**
 * A poppet valve, origin at the centre of its head face with the stem along +Y.
 *
 * @param {Object} [o]
 * @param {number} [o.head=16.5] - Head radius.
 * @param {number} [o.stem=3] - Stem radius.
 * @param {number} [o.length=104]
 * @return {BufferGeometry}
 */
export function valveGeometry( { head = 16.5, stem = 3, length = 104 } = {} ) {

	const profile = [[ 0, 0 ], [ head - 0.8, 0 ], [ head, 0.8 ], [ head, 1.8 ], [ head - 3.2, 5 ]];
	// the tulip: a concave sweep from the seat face into the stem
	for ( let i = 1; i <= 8; i ++ ) {

		const t = i / 8, u = 1 - t;
		const r = u * u * ( head - 3.2 ) + 2 * u * t * ( stem + 0.4 ) + t * t * stem;
		const y = u * u * 5 + 2 * u * t * 7 + t * t * 20;
		profile.push( [ r, y ] );

	}

	profile.push( [ stem, length - 6 ], [ stem - 0.7, length - 5.4 ], [ stem - 0.7, length - 3.6 ], [ stem, length - 3 ], [ stem, length - 0.5 ], [ stem - 0.5, length ], [ 0, length ] );
	return revolve( profile, 36 );

}

/**
 * A helical compression spring with closed ends, standing on the origin along +Y. Scale it
 * along Y to compress it.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=10.5] - Coil radius to the wire centre.
 * @param {number} [o.wire=1.9] - Wire radius.
 * @param {number} [o.length=44]
 * @param {number} [o.turns=7]
 * @return {BufferGeometry}
 */
export function springGeometry( { radius = 10.5, wire = 1.9, length = 44, turns = 7 } = {} ) {

	const along = 26 * turns, around = 8;
	const pos = new Float32Array( ( along + 1 ) * ( around + 1 ) * 3 ), idx = [];
	const h = length - 2 * wire;
	for ( let i = 0; i <= along; i ++ ) {

		const t = i / along, a = t * turns * TAU;
		const y = wire + h * t * t * ( 3 - 2 * t ); // coils close up towards both ends
		const dy = h * 6 * t * ( 1 - t ) / ( turns * TAU ); // rise per radian, for the tube's frame
		const cx = Math.cos( a ), cz = Math.sin( a ), n = Math.hypot( radius, dy );
		// binormal of the helix: perpendicular to the radial direction and to the tangent
		const bx = - dy * - cz / n, by = radius / n, bz = - dy * cx / n;
		for ( let j = 0; j <= around; j ++ ) {

			const b = j / around * TAU, c = Math.cos( b ), s = Math.sin( b ), o = ( i * ( around + 1 ) + j ) * 3;
			pos[ o ] = radius * cx + wire * ( c * cx + s * bx );
			pos[ o + 1 ] = y + wire * s * by;
			pos[ o + 2 ] = radius * cz + wire * ( c * cz + s * bz );

		}

	}

	for ( let i = 0; i < along; i ++ ) for ( let j = 0; j < around; j ++ ) {

		const a = i * ( around + 1 ) + j, b = a + around + 1;
		idx.push( a, a + 1, b, b, a + 1, b + 1 );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	return finish( g, 60 );

}

/**
 * An inverted bucket tappet, its top face (the cam's contact surface) on the origin, body along -Y.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=15]
 * @param {number} [o.height=11]
 * @return {BufferGeometry}
 */
export function tappetGeometry( { radius = 15, height = 11 } = {} ) {

	const r = radius, h = height;
	return revolve( [[ 0, - 3 ], [ r - 2, - 3 ], [ r - 2, - h ], [ r, - h ], [ r, - 0.8 ], [ r - 0.8, 0 ], [ 0, 0 ]], 48 );

}

/**
 * The spring retainer that locks onto the valve stem, its underside on the origin.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=12.5]
 * @param {number} [o.stem=3]
 * @return {BufferGeometry}
 */
export function retainerGeometry( { radius = 12.5, stem = 3 } = {} ) {

	return revolve( [[ stem, - 3 ], [ stem + 3.5, - 3 ], [ radius - 4, 0 ], [ radius, 0 ], [ radius, 1.6 ], [ stem + 4, 3 ], [ stem, 3 ], [ stem, - 3 ]], 40 );

}

/**
 * Radius of a cam lobe at `angle` radians from its nose.
 *
 * @param {number} angle
 * @param {number} [base=15]
 * @param {number} [lift=9]
 * @param {number} [halfAngle=1.08] - Half the lobe's angular extent, radians.
 * @return {number}
 */
export function camRadius( angle, base = 15, lift = 9, halfAngle = 1.08 ) {

	const a = Math.abs( Math.atan2( Math.sin( angle ), Math.cos( angle ) ) );
	if ( a >= halfAngle ) return base;
	const c = 0.5 * ( 1 + Math.cos( Math.PI * a / halfAngle ) );
	return base + lift * c * c * ( 3 - 2 * c );

}

/**
 * Lift of a flat tappet riding a lobe turned `angle` radians away from the tappet: the lobe's
 * support in the tappet's direction, which is how a flat follower really meets a cam.
 *
 * @param {number} angle
 * @param {number} [base=15]
 * @param {number} [lift=9]
 * @param {number} [halfAngle=1.08]
 * @return {number}
 */
export function camLift( angle, base = 15, lift = 9, halfAngle = 1.08 ) {

	let best = base;
	for ( let i = - 48; i <= 48; i ++ ) {

		const a = i / 48 * halfAngle;
		const h = camRadius( a, base, lift, halfAngle ) * Math.cos( a - angle );
		if ( h > best ) best = h;

	}

	return best - base;

}

/**
 * A camshaft along Z with one lobe per valve and a bearing journal between cylinders.
 * Lobe noses point along +Y turned by each entry of `noses`.
 *
 * @param {Object} o
 * @param {Array<number>} o.centres - Z of each lobe.
 * @param {Array<number>} o.noses - Nose angle of each lobe about Z, radians from +Y.
 * @param {number} [o.base=15]
 * @param {number} [o.lift=9]
 * @param {number} [o.width=15]
 * @param {number} [o.shaft=10.5]
 * @param {Array<number>} [o.span] - Z of the shaft's two ends; defaults to just past the outer lobes.
 * @return {{shaft: BufferGeometry, lobes: BufferGeometry}}
 */
export function camshaftGeometry( { centres, noses, base = 15, lift = 9, width = 15, shaft = 10.5, span } ) {

	const lobe = new Shape(), n = 84;
	for ( let i = 0; i < n; i ++ ) {

		const a = i / n * TAU, r = camRadius( a, base, lift );
		// angle measured from +Y so the nose points up
		if ( i === 0 ) lobe.moveTo( - r * Math.sin( a ), r * Math.cos( a ) );
		else lobe.lineTo( - r * Math.sin( a ), r * Math.cos( a ) );

	}

	lobe.closePath();
	const lobes = centres.map( ( z, i ) => {

		const g = new ExtrudeGeometry( lobe, { depth: width - 1.6, bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.8, bevelOffset: - 0.8, bevelSegments: 1 } );
		g.translate( 0, 0, - ( width - 1.6 ) / 2 );
		return finish( g, 30 ).rotateZ( noses[ i ] ).translate( 0, 0, z );

	} );

	const z0 = span ? span[ 0 ] : Math.min( ...centres ) - 26, z1 = span ? span[ 1 ] : Math.max( ...centres ) + 26, c = 1;
	const body = revolve( [[ 0, z0 ], [ shaft - c, z0 ], [ shaft, z0 + c ], [ shaft, z1 - c ], [ shaft - c, z1 ], [ 0, z1 ]], 40 ).rotateX( Math.PI / 2 );
	return { shaft: body, lobes: assemble( lobes ) };

}

// --- timing drive and flywheel -----------------------------------------------

/** A toothed rim in the XY plane: `teeth` trapezoidal teeth between a root and a tip radius. */
function toothedOutline( teeth, root, tip, duty = 0.5 ) {

	const s = new Shape();
	for ( let i = 0; i < teeth; i ++ ) {

		const a = i / teeth * TAU, w = TAU / teeth;
		const pts = [[ root, 0 ], [ tip, w * 0.12 ], [ tip, w * ( duty - 0.02 ) ], [ root, w * ( duty + 0.1 ) ]];
		for ( const [ r, da ] of pts ) {

			const x = r * Math.cos( a + da ), y = r * Math.sin( a + da );
			if ( i === 0 && da === 0 ) s.moveTo( x, y );
			else s.lineTo( x, y );

		}

	}

	s.closePath();
	return s;

}

/**
 * A toothed timing pulley in the XY plane, with lightening windows when it is large enough.
 *
 * @param {Object} [o]
 * @param {number} [o.teeth=40]
 * @param {number} [o.pitch=6.2832] - Belt tooth pitch; the pitch radius is teeth * pitch / 2π.
 * @param {number} [o.width=22]
 * @param {number} [o.bore=8]
 * @return {BufferGeometry} With `userData.radius`, the radius the belt's inner face rides on.
 */
export function timingPulleyGeometry( { teeth = 40, pitch = TAU, width = 22, bore = 8 } = {} ) {

	const rp = teeth * pitch / TAU, tip = rp, root = rp - 2.2;
	const s = toothedOutline( teeth, root, tip );
	s.holes.push( circlePath( 0, 0, bore ) );
	const ink = [];
	if ( rp > 30 ) {

		// four windows between hub and rim
		const r0 = rp * 0.36, r1 = rp * 0.74, half = 0.5;
		for ( let i = 0; i < 4; i ++ ) {

			const a = i * Math.PI / 2 + Math.PI / 4, w = new Path();
			w.absarc( 0, 0, r1, a - half, a + half, false );
			w.absarc( 0, 0, r0, a + half * 0.8, a - half * 0.8, true );
			w.closePath();
			s.holes.push( w );

		}

	}

	const g = assemble( [ extrude( s, width, { chamfer: 0.8, curveSegments: 24 } ) ], ink );
	g.userData.radius = tip;
	return g;

}

/**
 * The path of a belt wrapped around pulleys, as a closed polyline of evenly spaced points.
 * Pulleys are listed counter-clockwise around the loop; the belt takes the outer tangents.
 *
 * @param {Array<{x: number, y: number, r: number}>} pulleys
 * @param {number} [step=1.5] - Spacing of the samples.
 * @return {{points: Array<number>, length: number}} Flat [ x, y, ... ] samples and the loop length.
 */
export function beltPath( pulleys, step = 1.5 ) {

	const n = pulleys.length, runs = [];
	// the outer tangent between consecutive pulleys, on the right of the direction of travel
	for ( let i = 0; i < n; i ++ ) {

		const a = pulleys[ i ], b = pulleys[ ( i + 1 ) % n ];
		const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot( dx, dy );
		const base = Math.atan2( dy, dx ), tilt = Math.asin( ( a.r - b.r ) / d );
		const ang = base - Math.PI / 2 + tilt; // direction from each centre to its tangent point
		runs.push( { ang, x0: a.x + a.r * Math.cos( ang ), y0: a.y + a.r * Math.sin( ang ), x1: b.x + b.r * Math.cos( ang ), y1: b.y + b.r * Math.sin( ang ) } );

	}

	const pts = [];
	for ( let i = 0; i < n; i ++ ) {

		const run = runs[ i ], next = runs[ ( i + 1 ) % n ], p = pulleys[ ( i + 1 ) % n ];
		const len = Math.hypot( run.x1 - run.x0, run.y1 - run.y0 ), m = Math.max( 1, Math.round( len / step ) );
		for ( let k = 0; k < m; k ++ ) pts.push( run.x0 + ( run.x1 - run.x0 ) * k / m, run.y0 + ( run.y1 - run.y0 ) * k / m );
		let sweep = next.ang - run.ang;
		while ( sweep < 0 ) sweep += TAU;
		const q = Math.max( 1, Math.round( sweep * p.r / step ) );
		for ( let k = 0; k < q; k ++ ) pts.push( p.x + p.r * Math.cos( run.ang + sweep * k / q ), p.y + p.r * Math.sin( run.ang + sweep * k / q ) );

	}

	let length = 0;
	for ( let i = 0; i < pts.length; i += 2 ) {

		const j = ( i + 2 ) % pts.length;
		length += Math.hypot( pts[ j ] - pts[ i ], pts[ j + 1 ] - pts[ i + 1 ] );

	}

	return { points: pts, length };

}

/**
 * A toothed belt along a `beltPath`, teeth facing the pulleys. `shift` slides the teeth
 * along the loop, so a belt is advanced by rebuilding it at a new shift or by cycling a few
 * prebuilt phases of one tooth pitch.
 *
 * @param {{points: Array<number>, length: number}} path - Inner face of the belt.
 * @param {Object} [o]
 * @param {number} [o.width=20]
 * @param {number} [o.thickness=2.6] - Backing thickness.
 * @param {number} [o.tooth=2] - Tooth depth.
 * @param {number} [o.pitch=6.2832]
 * @param {number} [o.shift=0] - Distance to slide the teeth along the loop.
 * @return {BufferGeometry}
 */
export function beltGeometry( path, { width = 20, thickness = 2.6, tooth = 2, pitch = TAU, shift = 0 } = {} ) {

	const p = path.points, n = p.length / 2;
	const count = Math.round( path.length / pitch ), actual = path.length / count;
	const outer = [], inner = [];
	let s = 0;
	for ( let i = 0; i < n; i ++ ) {

		const a = ( i - 1 + n ) % n, b = ( i + 1 ) % n;
		let tx = p[ b * 2 ] - p[ a * 2 ], ty = p[ b * 2 + 1 ] - p[ a * 2 + 1 ];
		const l = Math.hypot( tx, ty );
		tx /= l;
		ty /= l;
		// travelling counter-clockwise, the outside of the loop is on the right
		const nx = ty, ny = - tx;
		const u = ( ( ( s - shift ) / actual ) % 1 + 1 ) % 1;
		const depth = u < 0.5 ? tooth * Math.min( 1, Math.min( u, 0.5 - u ) / 0.08 ) : 0;
		outer.push( p[ i * 2 ] + nx * thickness, p[ i * 2 + 1 ] + ny * thickness );
		inner.push( p[ i * 2 ] - nx * depth, p[ i * 2 + 1 ] - ny * depth );
		s += Math.hypot( p[ b * 2 ] - p[ i * 2 ], p[ b * 2 + 1 ] - p[ i * 2 + 1 ] );

	}

	const shape = new Shape();
	for ( let i = 0; i < n; i ++ ) i === 0 ? shape.moveTo( outer[ 0 ], outer[ 1 ] ) : shape.lineTo( outer[ i * 2 ], outer[ i * 2 + 1 ] );
	shape.closePath();
	const hole = new Path();
	for ( let i = 0; i < n; i ++ ) i === 0 ? hole.moveTo( inner[ 0 ], inner[ 1 ] ) : hole.lineTo( inner[ i * 2 ], inner[ i * 2 + 1 ] );
	hole.closePath();
	shape.holes.push( hole );
	return extrude( shape, width );

}

/**
 * A flywheel in the XY plane with a starter ring gear around its rim.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=120]
 * @param {number} [o.teeth=104]
 * @param {number} [o.thickness=22]
 * @return {BufferGeometry}
 */
export function flywheelGeometry( { radius = 120, teeth = 104, thickness = 22 } = {} ) {

	const ring = toothedOutline( teeth, radius - 3.4, radius, 0.42 );
	ring.holes.push( circlePath( 0, 0, radius - 9 ) );
	const disc = new Shape();
	disc.absarc( 0, 0, radius - 9, 0, TAU, false );
	disc.holes.push( circlePath( 0, 0, 14 ) );
	for ( let i = 0; i < 6; i ++ ) disc.holes.push( circlePath( 30 * Math.cos( i * TAU / 6 ), 30 * Math.sin( i * TAU / 6 ), 4.2 ) );
	const hub = new Shape();
	hub.absarc( 0, 0, 46, 0, TAU, false );
	hub.holes.push( circlePath( 0, 0, 14 ) );
	for ( let i = 0; i < 6; i ++ ) hub.holes.push( circlePath( 30 * Math.cos( i * TAU / 6 ), 30 * Math.sin( i * TAU / 6 ), 4.2 ) );
	const rim = new Shape();
	rim.absarc( 0, 0, radius - 9, 0, TAU, false );
	rim.holes.push( circlePath( 0, 0, radius - 30 ) );
	const ink = [];
	for ( const z of [ thickness * 0.3, - thickness * 0.3 ] ) {

		inkCircleXY( ink, 0, 0, z, 46, 64 );
		inkCircleXY( ink, 0, 0, z, radius - 30, 96 );

	}

	return assemble( [
		extrude( ring, thickness * 0.62, { curveSegments: 8 } ),
		extrude( disc, thickness * 0.6, { curveSegments: 96 } ),
		extrude( hub, thickness, { chamfer: 1, curveSegments: 64 } ),
		extrude( rim, thickness, { chamfer: 1, curveSegments: 96 } )
	], ink );

}

/**
 * A spark plug standing on the origin, electrodes at y = 0 pointing down, terminal at the top.
 * Returned in three geometries so shell, insulator and electrodes can be coloured apart.
 *
 * @return {{shell: BufferGeometry, insulator: BufferGeometry, electrode: BufferGeometry}}
 */
export function sparkPlugGeometry() {

	const shell = assemble( [
		revolve( [[ 2.6, 3 ], [ 6, 3 ], [ 6, 21 ], [ 9.5, 22 ], [ 9.5, 24 ], [ 4.2, 24 ], [ 4.2, 3.6 ], [ 2.6, 3 ]], 32 ),
		finish( new CylinderGeometry( 9.2, 9.2, 9, 6 ).translate( 0, 28.5, 0 ) ),
		revolve( [[ 4.2, 33 ], [ 8, 33 ], [ 7, 36 ], [ 4.2, 36 ], [ 4.2, 33 ]], 32 )
	] );
	const insulator = revolve( [[ 0, 2 ], [ 2.4, 2 ], [ 4.1, 8 ], [ 4.1, 36 ], [ 5.4, 38 ], [ 5.4, 41 ], [ 4.6, 42 ], [ 5.4, 43 ], [ 5.4, 46 ], [ 4.6, 47 ], [ 5.4, 48 ], [ 5.4, 51 ], [ 4.4, 53 ], [ 0, 53 ]], 32 );
	const side = new Shape();
	side.moveTo( 4.4, 3 );
	side.lineTo( 5.8, 3 );
	side.lineTo( 5.8, - 1.2 );
	side.lineTo( - 1.2, - 1.2 );
	side.lineTo( - 1.2, 0 );
	side.lineTo( 4.4, 0 );
	side.closePath();
	const electrode = assemble( [
		revolve( [[ 0, 0.9 ], [ 1.1, 0.9 ], [ 1.1, 3 ], [ 0, 3 ]], 16 ),
		extrude( side, 2.2 ),
		revolve( [[ 0, 53 ], [ 2.6, 53 ], [ 2.6, 56 ], [ 3.4, 57 ], [ 3.4, 60 ], [ 2.4, 61 ], [ 0, 61 ]], 24 )
	] );
	return { shell, insulator, electrode };

}

/**
 * A fuel injector with its nozzle tip on the origin, spraying along -Y, body along +Y.
 *
 * @return {{body: BufferGeometry, coil: BufferGeometry}} The steel body and the plastic solenoid housing.
 */
export function injectorGeometry() {

	const body = revolve( [[ 0, 0 ], [ 1.6, 0 ], [ 2.6, 1.2 ], [ 2.6, 9 ], [ 4.4, 10 ], [ 4.4, 16 ], [ 5.2, 17 ], [ 5.2, 19.5 ], [ 4.4, 20.5 ], [ 4.4, 24 ], [ 6.2, 25 ], [ 6.2, 27 ], [ 0, 27 ]], 32 );
	const coil = revolve( [[ 0, 27 ], [ 7.6, 27 ], [ 8.4, 28 ], [ 8.4, 44 ], [ 7.4, 45.5 ], [ 5, 46 ], [ 5, 50 ], [ 6, 51 ], [ 6, 54 ], [ 5, 55 ], [ 5, 58 ], [ 4, 59 ], [ 0, 59 ]], 32 );
	return { body, coil };

}

// --- single-cylinder block ----------------------------------------------------

/**
 * A closed shape through a list of [ x, y ] points.
 *
 * @param {Array<Array<number>>} points
 * @return {Shape}
 */
export function polygon( points ) {

	const s = new Shape();
	points.forEach( ( [ x, y ], i ) => i === 0 ? s.moveTo( x, y ) : s.lineTo( x, y ) );
	s.closePath();
	return s;

}

/** Points of a quadratic curve from `a` through control `c` to `b`, without the start point. */
function bend( a, c, b, n = 10 ) {

	const out = [];
	for ( let i = 1; i <= n; i ++ ) {

		const t = i / n, u = 1 - t;
		out.push( [ u * u * a[ 0 ] + 2 * u * t * c[ 0 ] + t * t * b[ 0 ], u * u * a[ 1 ] + 2 * u * t * c[ 1 ] + t * t * b[ 1 ] ] );

	}

	return out;

}

/** Mirrors a right-hand half outline (listed from the centre line outwards and back) about x = 0. */
function mirrored( half ) {

	const left = half.filter( ( [ x ] ) => x !== 0 ).map( ( [ x, y ] ) => [ - x, y ] ).reverse();
	return half.concat( left );

}

/**
 * A crankcase: a shell around the crank's sweep, open at the top for the cylinders, with a
 * wall at each main bearing. The crank axis is the origin's Z axis and the cylinders sit on
 * the flat top face.
 *
 * @param {Object} [o]
 * @param {number} [o.cylinders=1]
 * @param {number} [o.pitch=104] - Distance between cylinder centres.
 * @param {number} [o.sweep=80] - Radius the crank needs to turn freely.
 * @param {number} [o.top=92] - Height of the face the cylinders bolt to.
 * @param {number} [o.opening=48] - Half width of the opening for the cylinders.
 * @param {number} [o.wall=30] - Thickness of each bearing wall.
 * @param {number} [o.bearing=27.2] - Main bearing bore radius.
 * @return {BufferGeometry}
 */
export function crankcaseGeometry( { cylinders = 1, pitch = 104, sweep = 80, top = 92, opening = 48, wall = 30, bearing = 27.2 } = {} ) {

	const W = sweep + 14, floor = - sweep - 16, foot = 22, length = pitch - wall;
	// right half of the outside, from the top edge down to the centre of the floor
	const outside = [[ W, top ], [ W, floor + 12 ], [ W + foot, floor + 12 ], [ W + foot, floor ], [ 0, floor ]];
	const outer = mirrored( outside );

	const yc = Math.sqrt( sweep * sweep - opening * opening ), a0 = Math.atan2( yc, opening );
	const shell = new Shape();
	shell.moveTo( opening, top );
	for ( const [ x, y ] of outer ) shell.lineTo( x, y );
	shell.lineTo( - opening, top );
	shell.lineTo( - opening, yc );
	shell.absarc( 0, 0, sweep, Math.PI - a0, TAU + a0, false );
	shell.lineTo( opening, top );

	const end = new Shape();
	end.moveTo( outer[ 0 ][ 0 ], outer[ 0 ][ 1 ] );
	for ( let i = 1; i < outer.length; i ++ ) end.lineTo( outer[ i ][ 0 ], outer[ i ][ 1 ] );
	end.closePath();
	end.holes.push( circlePath( 0, 0, bearing ) );

	const pieces = [], ink = [], half = cylinders * pitch / 2;
	for ( let i = 0; i < cylinders; i ++ ) pieces.push( extrude( shell, length, { curveSegments: 64 } ).translate( 0, 0, ( i + 0.5 ) * pitch - half ) );
	for ( let i = 0; i <= cylinders; i ++ ) pieces.push( extrude( end, wall, { curveSegments: 48 } ).translate( 0, 0, i * pitch - half ) );
	for ( const side of [ 1, - 1 ] ) inkCircleXY( ink, 0, 0, side * ( half + wall / 2 ), bearing + 9, 64 ); // bearing boss
	return assemble( pieces, ink, true );

}

/** Turns a solid inside out, so that it reads as a cavity within another solid. */
function hollow( g ) {

	const p = g.attributes.position.array, n = g.attributes.normal.array;
	for ( let i = 0; i < p.length; i += 9 ) {

		for ( let j = 0; j < 3; j ++ ) {

			const t = p[ i + 3 + j ], m = n[ i + 3 + j ];
			p[ i + 3 + j ] = p[ i + 6 + j ];
			p[ i + 6 + j ] = t;
			n[ i + 3 + j ] = n[ i + 6 + j ];
			n[ i + 6 + j ] = m;

		}

	}

	for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}

/**
 * The cylinder block of an inline engine: one casting with a bore per cylinder and a coolant
 * jacket that wraps all of them. The crankshaft runs along Z below it; heights are measured
 * from the crank axis.
 *
 * @param {Object} [o]
 * @param {number} [o.cylinders=4]
 * @param {number} [o.pitch=104] - Distance between cylinder centres.
 * @param {number} [o.bore=86]
 * @param {number} [o.base=92] - Height of the crankcase face it stands on.
 * @param {number} [o.deck=221] - Height of the top face that meets the head.
 * @return {BufferGeometry}
 */
export function cylinderBlockGeometry( { cylinders = 4, pitch = 104, bore = 86, base = 92, deck = 221 } = {} ) {

	const r = bore / 2, centres = [];
	for ( let i = 0; i < cylinders; i ++ ) centres.push( ( i - ( cylinders - 1 ) / 2 ) * pitch );
	const L = centres[ cylinders - 1 ] + r + 27, Wd = r + 27, c = 18;

	// plan view, cylinders along the shape's X: a rounded slab with the bores through it
	const plan = new Shape();
	plan.moveTo( - L + c, - Wd );
	plan.lineTo( L - c, - Wd );
	plan.absarc( L - c, - Wd + c, c, - Math.PI / 2, 0, false );
	plan.lineTo( L, Wd - c );
	plan.absarc( L - c, Wd - c, c, 0, Math.PI / 2, false );
	plan.lineTo( - L + c, Wd );
	plan.absarc( - L + c, Wd - c, c, Math.PI / 2, Math.PI, false );
	plan.lineTo( - L, - Wd + c );
	plan.absarc( - L + c, - Wd + c, c, Math.PI, Math.PI * 1.5, false );
	for ( const x of centres ) plan.holes.push( circlePath( x, 0, r ) );

	// the jacket follows the bores: the outline of overlapping circles around them, less a liner wall each
	const R = r + 14, lap = pitch < 2 * R ? Math.acos( pitch / 2 / R ) : 0;
	const jacket = new Shape();
	centres.forEach( ( x, i ) => jacket.absarc( x, 0, R, Math.PI + ( i > 0 ? lap : 0 ), TAU - ( i < cylinders - 1 ? lap : 0 ), false ) );
	for ( let i = cylinders - 1; i >= 0; i -- ) jacket.absarc( centres[ i ], 0, R, i < cylinders - 1 ? lap : 0, Math.PI - ( i > 0 ? lap : 0 ), false );
	for ( const x of centres ) jacket.holes.push( circlePath( x, 0, r + 6 ) );

	const stand = ( g, y0, y1 ) => g.rotateX( - Math.PI / 2 ).rotateY( Math.PI / 2 ).translate( 0, ( y0 + y1 ) / 2, 0 );
	return assemble( [
		stand( extrude( plan, deck - base, { curveSegments: 64 } ), base, deck ),
		hollow( stand( extrude( jacket, deck - base - 45, { curveSegments: 64 } ), base + 34, deck - 11 ) )
	] );

}

/**
 * A water-cooled cylinder barrel, turned about Y: liner, coolant jacket, a spigot that drops
 * into the crankcase and flanges at both ends. Heights are measured from the crank axis.
 *
 * @param {Object} [o]
 * @param {number} [o.bore=86]
 * @param {number} [o.base=92] - Height of the crankcase face it stands on.
 * @param {number} [o.deck=221] - Height of the top face that meets the head.
 * @return {BufferGeometry}
 */
export function cylinderBarrelGeometry( { bore = 86, base = 92, deck = 221 } = {} ) {

	const r = bore / 2;
	const body = revolve( [
		[ r, base - 12 ], [ r + 5, base - 12 ], [ r + 5, base ], [ r + 27, base ], [ r + 27, base + 9 ], [ r + 20, base + 12 ],
		[ r + 20, deck - 12 ], [ r + 27, deck - 9 ], [ r + 27, deck ], [ r, deck ], [ r, base - 12 ]
	], 96 );
	// the coolant jacket is a closed cavity, listed clockwise so its walls face into it
	const jacket = revolve( [[ r + 6, base + 34 ], [ r + 6, deck - 11 ], [ r + 14, deck - 11 ], [ r + 14, base + 34 ], [ r + 6, base + 34 ]], 96 );
	return assemble( [ body, jacket ] );

}

/**
 * A twin-cam cylinder head: pent-roof chambers, ports, pockets for the springs and tappets,
 * spark plug wells and towers that carry the camshafts. The origin is the centre of its
 * bottom face, the cylinders lie along Z and the valves lean `tilt` degrees outwards in X.
 * With two valves per cylinder they sit on the cylinder's centre line; with four they sit
 * 18 either side of it, around the plug.
 *
 * @param {Object} [o]
 * @param {number} [o.cylinders=1]
 * @param {number} [o.pitch=104] - Distance between cylinder centres.
 * @param {number} [o.valves=2] - Valves per cylinder, 2 or 4.
 * @param {number} [o.bore=86]
 * @param {number} [o.tilt=20]
 * @return {BufferGeometry} With `userData.valve` (position of a valve head centre on the +X
 *     side) and `userData.cam` (camshaft centre on the +X side, for a valve train of the default sizes).
 */
export function cylinderHeadGeometry( { cylinders = 1, pitch = 104, valves = 2, bore = 86, tilt = 20 } = {} ) {

	const r = bore / 2, t = tilt * DEG, sn = Math.sin( t ), cs = Math.cos( t );
	const apex = r * Math.tan( t ), W = r + 35, H = 100;
	const vx = 17.5, vy = apex - vx * Math.tan( t ); // valve head centre, on the chamber roof
	const along = ( d, across ) => [ vx + d * sn + across * cs, vy + d * cs - across * sn ]; // valve-axis coordinates
	const throat = 13, seat = 48, pocket = 15.5, camAt = 106.5 + 15;
	const cam = along( camAt, 0 );

	const p1 = along( 0, - throat ), p1up = along( 16, - throat ), p2 = along( 0, throat ), p2up = along( 9, throat );
	const exitTop = 42, exitBottom = 16;
	const inner = along( seat, - pocket ), outerCorner = along( seat, pocket );
	const up = ( p ) => [ p[ 0 ] + ( H - p[ 1 ] ) / cs * sn, H ]; // follow the valve axis to the top face
	const well = [[ 11, H ], [ 11, 38 ], [ 0, 38 ]];

	// right halves of the head's cross-sections, from the chamber's ridge round to the top centre
	// Slices that touch share every corner along their common outline, so that the joints
	// between them can be recognised and left out of the part's edges.
	const t0 = [ cam[ 0 ] + 18, H ], t1 = [ cam[ 0 ] - 18, H ], side = [[ W, 0 ], [ W, exitBottom ], [ W, exitTop ], [ W, H ]];
	const solidTop = [ t0, up( outerCorner ), t1, up( inner ) ];
	const ported = ( withWell ) => [[ 0, apex ], p1, p1up, ...bend( p1up, [ 24, exitTop ], [ 50, exitTop ] ), [ W, exitTop ], [ W, H ], t0,
		up( outerCorner ), outerCorner, inner, up( inner ), ...( withWell ? well : [[ 11, H ], [ 0, H ]] ) ];
	const profiles = {
		ported: ported( false ), // through a valve: port, tappet pocket
		portedWell: ported( true ), // through a valve and the plug together
		welled: [[ 0, apex ], p1, p2, [ r, 0 ], ...side, ...solidTop, ...well ], // through the plug only
		flank: [[ 0, apex ], p1, p2, [ r, 0 ], ...side, ...solidTop, [ 11, H ], [ 0, H ]] // solid above the chamber
	};
	// the island under each port, which carries the valve seat
	const island = [[ r, 0 ], [ W, 0 ], [ W, exitBottom ], [ 50, exitBottom ], ...bend( [ 50, exitBottom ], [ 40, exitBottom ], p2up, 6 ), p2 ];
	const tower = [[ 0, 0 ], [ r, 0 ], ...side, t0, [ cam[ 0 ] + 18, cam[ 1 ] ]];
	for ( let i = 1; i <= 16; i ++ ) tower.push( [ cam[ 0 ] + 18 * Math.cos( i / 16 * Math.PI ), cam[ 1 ] + 18 * Math.sin( i / 16 * Math.PI ) ] );
	tower.push( t1, up( inner ), [ 11, H ], [ 0, H ] );
	const end = polygon( mirrored( tower ) );
	end.holes.push( circlePath( cam[ 0 ], cam[ 1 ], 10.7 ), circlePath( - cam[ 0 ], cam[ 1 ], 10.7 ) );

	// slices across one cylinder, as [ profile, centre, width ]; the towers stand between cylinders
	const towerWidth = 16, reach = ( pitch - towerWidth ) / 2;
	const layout = valves === 4 ?
		[[ 'welled', 0, 4 ], [ 'ported', 18, 32 ], [ 'ported', - 18, 32 ], [ 'flank', ( 34 + reach ) / 2, reach - 34 ], [ 'flank', - ( 34 + reach ) / 2, reach - 34 ]] :
		[[ 'portedWell', 0, 32 ], [ 'flank', ( 16 + reach ) / 2, reach - 16 ], [ 'flank', - ( 16 + reach ) / 2, reach - 16 ]];

	const pieces = [], half = cylinders * pitch / 2;
	for ( let i = 0; i < cylinders; i ++ ) {

		const z = ( i + 0.5 ) * pitch - half;
		for ( const [ kind, dz, width ] of layout ) {

			pieces.push( extrude( polygon( mirrored( profiles[ kind ] ) ), width ).translate( 0, 0, z + dz ) );
			if ( kind === 'flank' || kind === 'welled' ) continue;
			pieces.push( extrude( polygon( island ), width ).translate( 0, 0, z + dz ) );
			pieces.push( extrude( polygon( island.map( ( [ x, y ] ) => [ - x, y ] ) ), width ).translate( 0, 0, z + dz ) );

		}

	}

	for ( let i = 0; i <= cylinders; i ++ ) pieces.push( extrude( end, towerWidth, { curveSegments: 32 } ).translate( 0, 0, i * pitch - half ) );

	const g = assemble( pieces, [], true );
	g.userData.valve = { x: vx, y: vy };
	g.userData.cam = { x: cam[ 0 ], y: cam[ 1 ] };
	return g;

}

// --- gears ---------------------------------------------------------------------

/** A bore in the XY plane with a keyway cut into its top. */
function keyedBore( radius, key ) {

	const half = key / 2, a = Math.asin( half / radius ), depth = radius + key * 0.45;
	const p = new Path();
	p.moveTo( half, depth );
	p.lineTo( half, radius * Math.cos( a ) );
	p.absarc( 0, 0, radius, Math.PI / 2 - a, Math.PI / 2 + a - TAU, true );
	p.lineTo( - half, depth );
	p.closePath();
	return p;

}

/**
 * A machined involute spur gear in the XY plane: toothed rim, a thinner web (with lightening
 * holes when there is room) and a hub with a keyed bore.
 *
 * @param {Object} [o]
 * @param {number} [o.teeth=20]
 * @param {number} [o.module=1] - Pitch diameter divided by the number of teeth.
 * @param {number} [o.thickness] - Face width; defaults to 3.2 modules.
 * @param {number} [o.bore] - Bore radius; defaults to a size that suits the gear.
 * @return {BufferGeometry} With `userData.gear` (pitch, base, tip and root radii) and `userData.bore`.
 */
export function spurGearGeometry( { teeth = 20, module: m = 1, thickness = 3.2 * m, bore } = {} ) {

	const g = gearOutline( teeth, m, 10 );
	if ( bore === undefined ) bore = Math.max( 1.1 * m, Math.min( g.rf * 0.3, 2.2 * m ) );
	const key = bore * 0.5, hub = bore * 1.75, rim = g.rf - 1.5 * m;
	const outline = () => {

		const s = new Shape();
		s.moveTo( g.pts[ 0 ], g.pts[ 1 ] );
		for ( let i = 2; i < g.pts.length; i += 2 ) s.lineTo( g.pts[ i ], g.pts[ i + 1 ] );
		s.closePath();
		return s;

	};

	const pieces = [], c = 0.08 * m;
	if ( rim - hub < 1.6 * m ) {

		// too small for a web: a solid blank with a raised hub
		const blank = outline();
		blank.holes.push( keyedBore( bore, key ) );
		pieces.push( extrude( blank, thickness, { chamfer: c } ) );

	} else {

		const ring = outline();
		ring.holes.push( circlePath( 0, 0, rim ) );
		pieces.push( extrude( ring, thickness, { chamfer: c } ) );

		const web = new Shape();
		web.absarc( 0, 0, rim, 0, TAU, false );
		web.holes.push( circlePath( 0, 0, hub ) );
		const holes = rim - hub > 3.2 * m ? ( teeth >= 28 ? 6 : 5 ) : 0, mid = ( rim + hub ) / 2, r = ( rim - hub ) * 0.3;
		for ( let i = 0; i < holes; i ++ ) web.holes.push( circlePath( mid * Math.cos( i * TAU / holes ), mid * Math.sin( i * TAU / holes ), r ) );
		pieces.push( extrude( web, thickness * 0.42, { curveSegments: 64 } ) );

	}

	const boss = new Shape();
	boss.absarc( 0, 0, hub, 0, TAU, false );
	boss.holes.push( keyedBore( bore, key ) );
	pieces.push( extrude( boss, thickness * 1.3, { chamfer: c, curveSegments: 48 } ) );

	const out = assemble( pieces );
	out.userData.gear = { rp: g.rp, rb: g.rb, ra: g.ra, rf: g.rf };
	out.userData.bore = bore;
	return out;

}

/**
 * A shaft along Z with a key standing on its top, to carry a gear made by `spurGearGeometry`.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=2]
 * @param {number} [o.length=12]
 * @param {number} [o.keyLength=4] - Length of the key, centred on the origin.
 * @return {BufferGeometry}
 */
export function keyedShaftGeometry( { radius = 2, length = 12, keyLength = 4 } = {} ) {

	const h = length / 2, c = radius * 0.08, key = radius * 0.5;
	const shaft = revolve( [[ 0, - h ], [ radius - c, - h ], [ radius, - h + c ], [ radius, h - c ], [ radius - c, h ], [ 0, h ]], 48 ).rotateX( Math.PI / 2 );
	const k = new Shape();
	k.moveTo( - key / 2 * 0.96, radius * 0.8 );
	k.lineTo( key / 2 * 0.96, radius * 0.8 );
	k.lineTo( key / 2 * 0.96, radius + key * 0.43 );
	k.lineTo( - key / 2 * 0.96, radius + key * 0.43 );
	k.closePath();
	return assemble( [ shaft, extrude( k, keyLength ) ] );

}
