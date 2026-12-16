// Valves, springs, cams and the timing drive: how the engine opens and closes its cylinders.
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Shape, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import {
	Figure, Section, ENGINE, parts, palette, withAlpha, shade, label, labelSize, line, circle, arrow, coil, plot, project, feather,
	smoothstep, logLerp
} from 'naz.js/explain';
import { stage, engineStage, part, cycleSlider, turn, STEEL, DARK, IRON } from './common.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2, SIDES = [ 1, - 1 ];

// Heights along one valve's axis, measured from the face of its head when it is shut, in millimetres.
const TRAIN = { seat: 48, spring: 44, retainer: 92, tappet: 107, cam: 122, base: 15, lift: 9 };

// --- helpers ---------------------------------------------------------------------

const _v = /*@__PURE__*/ new Vector3();

/**
 * Where a point given in an object's own coordinates lands on the figure, in CSS pixels.
 *
 * @param {Figure} f
 * @param {Object3D} object
 * @param {Camera} camera
 * @param {number} x
 * @param {number} y
 * @param {number} [z=0]
 * @return {{x: number, y: number}}
 */
function place( f, object, camera, x, y, z = 0 ) {

	return project( object.localToWorld( _v.set( x, y, z ) ), camera, f.width, f.height );

}

/**
 * A label joined to the point it names by a thin leader with a dot on the point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - The point named.
 * @param {number} y
 * @param {number} lx - Where the leader ends and the text starts.
 * @param {number} ly
 * @param {string} color
 * @param {number} [alpha=1]
 */
function callout( ctx, text, x, y, lx, ly, color, alpha = 1 ) {

	if ( alpha <= 0 ) return;
	const P = palette(), left = lx < x;
	ctx.save();
	ctx.globalAlpha *= alpha;
	line( ctx, x, y, lx, ly, withAlpha( P.ink, 0.5 ), 1 );
	circle( ctx, x, y, 2.4, P.ink );
	ctx.restore();
	label( ctx, text, lx + ( left ? - 6 : 6 ), ly, { color, size: labelSize( 16 ), align: left ? 'right' : 'left', alpha } );

}

/**
 * Points of a quadratic curve from `a` through control `c` to `b`, without the start point.
 *
 * @param {Array<number>} a
 * @param {Array<number>} c
 * @param {Array<number>} b
 * @param {number} [n=10]
 * @return {Array<Array<number>>}
 */
function bend( a, c, b, n = 10 ) {

	const out = [];
	for ( let i = 1; i <= n; i ++ ) {

		const t = i / n, u = 1 - t;
		out.push( [ u * u * a[ 0 ] + 2 * u * t * c[ 0 ] + t * t * b[ 0 ], u * u * a[ 1 ] + 2 * u * t * c[ 1 ] + t * t * b[ 1 ] ] );

	}

	return out;

}

/**
 * Where a flat follower touches a cam lobe: the lift, as `parts.camLift` gives it, and how far
 * to one side of the cam's centre line the point of contact lies.
 *
 * @param {number} angle - How far the lobe's nose is turned away from the follower, radians.
 * @param {number} base - Radius of the base circle.
 * @param {number} lift - Height of the nose above it.
 * @param {number} half - Half the lobe's angular extent, radians.
 * @param {{lift: number, offset: number}} out
 * @return {{lift: number, offset: number}}
 */
function followerContact( angle, base, lift, half, out ) {

	let best = base, offset = 0;
	for ( let i = - 48; i <= 48; i ++ ) {

		const a = i / 48 * half, r = parts.camRadius( a, base, lift, half ), h = r * Math.cos( a - angle );
		if ( h > best ) {

			best = h;
			offset = r * Math.sin( a - angle );

		}

	}

	out.lift = best - base;
	out.offset = offset;
	return out;

}

// --- parts the library does not have yet --------------------------------------------

/**
 * Part of a solid of revolution about the Y axis, closed by a flat face at each end: a split
 * ring, a half bush or one of a pair of collets.
 *
 * @param {Array<Array<number>>} profile - Closed outline of [ radius, y ] pairs, counter-clockwise.
 * @param {number} from - Start angle about Y in radians, measured from +X towards -Z.
 * @param {number} to - End angle.
 * @param {number} [segments=24]
 * @return {BufferGeometry}
 */
function revolveArc( profile, from, to, segments = 24 ) {

	const n = profile.length, pos = [];
	const at = ( j, a ) => [ profile[ j ][ 0 ] * Math.cos( a ), profile[ j ][ 1 ], - profile[ j ][ 0 ] * Math.sin( a ) ];
	// lays a triangle so that it faces along ( nx, ny, nz )
	const face = ( a, b, c, nx, ny, nz ) => {

		const ux = b[ 0 ] - a[ 0 ], uy = b[ 1 ] - a[ 1 ], uz = b[ 2 ] - a[ 2 ], vx = c[ 0 ] - a[ 0 ], vy = c[ 1 ] - a[ 1 ], vz = c[ 2 ] - a[ 2 ];
		const d = ( uy * vz - uz * vy ) * nx + ( uz * vx - ux * vz ) * ny + ( ux * vy - uy * vx ) * nz;
		if ( d >= 0 ) pos.push( ...a, ...b, ...c );
		else pos.push( ...a, ...c, ...b );

	};

	for ( let i = 0; i < segments; i ++ ) {

		const a0 = from + ( to - from ) * i / segments, a1 = from + ( to - from ) * ( i + 1 ) / segments, am = ( a0 + a1 ) / 2;
		for ( let j = 0; j < n; j ++ ) {

			const k = ( j + 1 ) % n, dr = profile[ k ][ 0 ] - profile[ j ][ 0 ], dy = profile[ k ][ 1 ] - profile[ j ][ 1 ];
			// outside a counter-clockwise outline is on the right of the direction of travel
			const nx = dy * Math.cos( am ), ny = - dr, nz = - dy * Math.sin( am );
			face( at( j, a0 ), at( k, a0 ), at( k, a1 ), nx, ny, nz );
			face( at( j, a0 ), at( k, a1 ), at( j, a1 ), nx, ny, nz );

		}

	}

	const faces = ShapeUtils.triangulateShape( profile.map( ( [ r, y ] ) => new Vector2( r, y ) ), [] );
	for ( const [ a, sign ] of [[ from, - 1 ], [ to, 1 ]] ) {

		const nx = - sign * Math.sin( a ), nz = - sign * Math.cos( a ); // along the direction of sweep at the far end, against it at the near one
		for ( const [ i, j, k ] of faces ) face( at( i, a ), at( j, a ), at( k, a ), nx, 0, nz );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return parts.finish( g );

}

/**
 * One of the two split collets (keepers) that lock a spring retainer to a valve stem: half of
 * a cone, wide end up, with a rib inside that sits in the stem's groove. It is drawn where it
 * sits on a valve made by `parts.valveGeometry`, whose head face is the origin, on the +X side.
 *
 * @param {Object} [o]
 * @param {number} [o.stem=3] - Stem radius.
 * @param {number} [o.length=104] - Length of the valve, which places the groove.
 * @param {number} [o.gap=8] - Angle left open between the two halves, degrees.
 * @return {BufferGeometry}
 */
function colletGeometry( { stem = 3, length = 104, gap = 8 } = {} ) {

	const r = stem + 0.04, y = length, half = ( 90 - gap / 2 ) * DEG;
	return revolveArc( [
		[ r, y - 8.5 ], [ 4.27, y - 8.5 ], [ 5.67, y - 2 ], [ r, y - 2 ],
		[ r, y - 3.05 ], [ r - 0.68, y - 3.65 ], [ r - 0.68, y - 5.35 ], [ r, y - 5.95 ]
	], - half, half, 20 );

}

/**
 * A spring retainer for split collets, the underside of its flange (where the spring pushes)
 * on the origin: a pilot that centres the spring, the flange, and a hub whose bore is a cone
 * that rides up the collets and squeezes them onto the stem.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=12.5] - Flange radius.
 * @return {BufferGeometry}
 */
function colletRetainerGeometry( { radius = 12.5 } = {} ) {

	return parts.revolve( [
		[ 3.5, - 2.5 ], [ 7.8, - 2.5 ], [ 8.3, - 1.8 ], [ 8.3, 0 ], [ radius, 0 ], [ radius, 1.4 ], [ radius - 0.6, 2 ], [ 8.5, 2 ], [ 7.9, 2.6 ],
		[ 7.9, 9 ], [ 7.3, 9.6 ], [ 5.614, 9.6 ], [ 3.5, - 0.2 ], [ 3.5, - 2.5 ]
	], 48 );

}

/**
 * The valve guide: a sleeve pressed into the head that the stem slides in, drawn on the
 * valve's axis with the origin at the face of the closed valve's head.
 *
 * @return {BufferGeometry}
 */
function valveGuideGeometry() {

	return parts.revolve( [[ 3.1, 24 ], [ 4.9, 24 ], [ 5.6, 25.4 ], [ 5.6, 52.6 ], [ 5, 53.4 ], [ 3.1, 53.4 ], [ 3.1, 24 ]], 40 );

}

/**
 * A slice of cylinder head around one valve, in the valve's own coordinates: the valve axis is
 * Y, the origin is the face of the closed valve's head and the port leaves towards +X. The
 * slice carries the seat, the port, the floor the spring stands on and the bore the tappet
 * slides in; it is meant to be cut open on the plane z = 0 with a `Section`.
 *
 * @param {Object} [o]
 * @param {boolean} [o.tower=false] - Add a bearing tower behind the valve that carries a camshaft 122 above the origin.
 * @return {BufferGeometry}
 */
function headSliceGeometry( { tower = false } = {} ) {

	const T = TRAIN, top = 104;
	// everything except the metal under the port: seat, throat, port roof and the pocket above it
	const main = [
		[ - 32, 2 ], [ - 16.3, 2 ], [ - 13.3, 5 ], [ - 13.3, 14 ],
		...bend( [ - 13.3, 14 ], [ - 13.3, 31 ], [ 4, 33 ] ), ...bend( [ 4, 33 ], [ 24, 35.5 ], [ 46, 42 ], 8 ),
		[ 46, top ], [ 22, top ], [ 15.2, top ], [ 15.2, 86 ], [ 13.6, 86 ], [ 13.6, T.seat ], [ - 13.6, T.seat ], [ - 13.6, 86 ], [ - 15.2, 86 ], [ - 15.2, top ], [ - 22, top ], [ - 32, top ]
	];
	const island = [[ 16.3, 2 ], [ 46, 2 ], [ 46, 20 ], ...bend( [ 46, 20 ], [ 15, 17 ], [ 13.3, 8 ] ), [ 13.3, 5 ]];
	// the wall behind, which holds the two together; it shares their corners so that the joint leaves no line
	const back = [[ - 32, 2 ], [ - 16.3, 2 ], [ 16.3, 2 ], [ 46, 2 ], [ 46, 20 ], [ 46, 42 ], [ 46, top ], [ 22, top ]];
	if ( tower ) {

		back.push( [ 22, T.cam ] );
		for ( let i = 1; i < 24; i ++ ) back.push( [ 22 * Math.cos( i / 24 * Math.PI ), T.cam + 22 * Math.sin( i / 24 * Math.PI ) ] );
		back.push( [ - 22, T.cam ] );

	} else back.push( [ 15.2, top ], [ - 15.2, top ] );
	back.push( [ - 22, top ], [ - 32, top ] );
	const wall = parts.polygon( back ), depth = tower ? 14 : 6;
	if ( tower ) wall.holes.push( parts.circlePath( 0, T.cam, 10.8 ) );
	return parts.assemble( [
		parts.extrude( parts.polygon( main ), 26 ).translate( 0, 0, - 5 ),
		parts.extrude( parts.polygon( island ), 26 ).translate( 0, 0, - 5 ),
		parts.extrude( wall, depth, { curveSegments: 40 } ).translate( 0, 0, - 18 - depth / 2 )
	], [], true );

}

/**
 * The ring pressed into the head that a valve closes against, turned about Y, with the
 * origin at the face of the closed valve's head: a 45 degree sealing face between two
 * shallower relief cuts that set its width.
 *
 * @return {BufferGeometry}
 */
function valveSeatGeometry() {

	return parts.revolve( [[ 17.4, 2.2 ], [ 19.5, 2.2 ], [ 19.5, 9 ], [ 13.3, 9 ], [ 13.3, 5.4 ], [ 13.9, 4.4 ], [ 15.6, 2.7 ], [ 17.4, 2.2 ]], 96 );

}

/**
 * The head casting around a valve seat ring made by `valveSeatGeometry`, turned about Y: the
 * roof of the combustion chamber, the recess for the ring and the port widening above it.
 *
 * @return {BufferGeometry}
 */
function seatPocketGeometry() {

	return parts.revolve( [[ 19.5, 2.2 ], [ 36, 2.2 ], [ 36, 32 ], [ 17, 32 ], ...bend( [ 17, 32 ], [ 13.3, 20 ], [ 13.3, 9 ], 12 ), [ 19.5, 9 ], [ 19.5, 2.2 ]], 96 );

}

/**
 * A head gasket for an inline block made by `parts.cylinderBlockGeometry`: a thin sheet lying
 * on the origin with a hole for each bore, for each head bolt and for the coolant that passes
 * between block and head, and a raised bead inked around every bore.
 *
 * @param {Object} [o]
 * @param {number} [o.cylinders=4]
 * @param {number} [o.pitch=104]
 * @param {number} [o.bore=86]
 * @param {number} [o.thickness=1.6]
 * @param {Array<Array<number>>} [o.bolts] - [ x, z ] of each bolt.
 * @return {BufferGeometry}
 */
function headGasketGeometry( { cylinders = 4, pitch = 104, bore = 86, thickness = 1.6, bolts = [] } = {} ) {

	const r = bore / 2, centres = [];
	for ( let i = 0; i < cylinders; i ++ ) centres.push( ( i - ( cylinders - 1 ) / 2 ) * pitch );
	const L = centres[ cylinders - 1 ] + r + 27, W = r + 27, c = 18, s = new Shape();
	// plan view with the cylinders along the shape's X, the outline of the block's deck
	s.moveTo( - L + c, - W );
	s.lineTo( L - c, - W );
	s.absarc( L - c, - W + c, c, - Math.PI / 2, 0, false );
	s.lineTo( L, W - c );
	s.absarc( L - c, W - c, c, 0, Math.PI / 2, false );
	s.lineTo( - L + c, W );
	s.absarc( - L + c, W - c, c, Math.PI / 2, Math.PI, false );
	s.lineTo( - L, - W + c );
	s.absarc( - L + c, - W + c, c, Math.PI, Math.PI * 1.5, false );
	const ink = [];
	for ( const x of centres ) {

		s.holes.push( parts.circlePath( x, 0, r + 1 ) );
		// coolant passages over the water jacket, clear of the bolts
		for ( const a of [ 62, 90, 118, 242, 270, 298 ] ) s.holes.push( parts.circlePath( x + ( r + 10.5 ) * Math.cos( a * DEG ), ( r + 10.5 ) * Math.sin( a * DEG ), a % 180 === 90 ? 4 : 3 ) );
		for ( const y of [ thickness / 2, - thickness / 2 ] ) for ( let i = 0; i < 64; i ++ ) {

			const a0 = i / 64 * TAU, a1 = ( i + 1 ) / 64 * TAU, b = r + 4.5;
			ink.push( b * Math.sin( a0 ), y, x + b * Math.cos( a0 ), b * Math.sin( a1 ), y, x + b * Math.cos( a1 ) ); // as the sheet lies once it is turned flat

		}

	}

	for ( const [ x, z ] of bolts ) s.holes.push( parts.circlePath( z, x, 5.6 ) );
	return parts.assemble( [ parts.extrude( s, thickness, { curveSegments: 48 } ).rotateX( - Math.PI / 2 ).rotateY( - Math.PI / 2 ) ], ink );

}

/**
 * A flanged hexagon bolt standing on the origin: the seating face of its flange is at y = 0,
 * the head rises above it and the shank hangs below, threaded at its end.
 *
 * @param {Object} [o]
 * @param {number} [o.length=135] - Under the flange.
 * @param {number} [o.shank=4.6] - Shank radius.
 * @param {number} [o.thread=38] - Threaded length.
 * @param {number} [o.pitch=1.5]
 * @return {BufferGeometry}
 */
function flangedBoltGeometry( { length = 135, shank = 4.6, thread = 38, pitch = 1.5 } = {} ) {

	const r = shank, flange = r * 1.9, profile = [[ 0, - length ], [ r - 1.2, - length ], [ r - 0.55, - length + 1 ]];
	for ( let y = - length + 1; y < - length + thread - 1e-6; y += pitch ) profile.push( [ r, y + pitch / 2 ], [ r - 0.55, y + pitch ] );
	profile.push( [ r, - length + thread + 1 ], [ r, - 1.2 ], [ r + 1.2, 0 ], [ flange, 0 ], [ flange, 1.3 ], [ flange - 2.2, 2.6 ], [ 0, 2.6 ] );
	const hex = r * 1.52, head = r * 1.35;
	return parts.assemble( [
		parts.revolve( profile, 24 ),
		parts.finish( new CylinderGeometry( hex, hex, head, 6 ).translate( 0, 2.6 + head / 2, 0 ) ),
		parts.revolve( [[ 0, 2.6 + head ], [ hex * 0.78, 2.6 + head ], [ hex * 0.7, 2.6 + head + 0.7 ], [ 0, 2.6 + head + 0.7 ]], 24 )
	] );

}

// --- one valve in its slice of head ---------------------------------------------------

/**
 * A valve with its spring, retainer, collets and tappet in a slice of head that is cut open on
 * the plane of the valve's axis. Everything hangs from `root`, in the slice's coordinates.
 *
 * @param {Group} root
 * @param {Object} [o]
 * @param {boolean} [o.tower=false] - Give the slice a camshaft bearing tower.
 * @param {boolean} [o.open=false] - Cut the retainer and the collets open as well.
 * @param {Object} [o.colors] - Overrides for valve, spring, retainer, collets and tappet.
 * @return {Object} The meshes by name, the `section` that cuts them and `pose( lift )`.
 */
function valveTrain( root, { tower = false, open = false, colors = {} } = {} ) {

	const P = palette(), T = TRAIN, C = Object.assign( { valve: P.c3, spring: STEEL, retainer: P.c3, collets: DARK, tappet: STEEL }, colors );
	const colletG = colletGeometry();
	const train = {
		section: new Section( root ),
		slice: part( headSliceGeometry( { tower } ), IRON ),
		guide: part( valveGuideGeometry(), '#B9B3A6' ),
		valve: part( parts.valveGeometry( { head: 16.5, length: 104 } ), C.valve ),
		spring: part( parts.springGeometry( { length: T.spring } ), C.spring, { threshold: 80 } ),
		retainer: part( colletRetainerGeometry(), C.retainer ),
		collets: [ part( colletG, C.collets ), part( colletG, C.collets ) ],
		tappet: part( parts.tappetGeometry(), C.tappet )
	};
	train.collets[ 1 ].rotation.y = Math.PI;
	root.add( train.slice, train.guide, train.valve, train.spring, train.retainer, train.collets[ 0 ], train.collets[ 1 ], train.tappet );
	train.section.add( train.slice, { angle: 45, spacing: 5 } ).add( train.guide, { angle: - 45, spacing: 2.4 } );
	if ( open ) {

		train.section.add( train.retainer, { angle: - 45, spacing: 1.8 } );
		for ( const collet of train.collets ) train.section.add( collet, { angle: 45, spacing: 1 } );

	}

	/**
	 * Pushes the valve open by `lift` millimetres, with everything that rides on it.
	 *
	 * @param {number} lift
	 */
	train.pose = ( lift ) => {

		train.valve.position.y = train.collets[ 0 ].position.y = train.collets[ 1 ].position.y = - lift;
		train.retainer.position.y = T.retainer - lift;
		train.tappet.position.y = T.tappet - lift;
		train.spring.position.y = T.seat;
		train.spring.scale.y = ( T.spring - lift ) / T.spring;

	};

	train.pose( 0 );
	return train;

}

const ASSEMBLY = [
	[ - 0.1, 0.15, 'the valve goes up through its guide' ],
	[ 0.15, 0.31, 'the spring drops over the stem' ],
	[ 0.31, 0.45, 'the retainer sits on the spring' ],
	[ 0.45, 0.55, 'the retainer is pressed down to bare the groove' ],
	[ 0.55, 0.73, 'two collets hook into the groove' ],
	[ 0.73, 0.84, 'the spring lifts the retainer and wedges the collets' ],
	[ 0.84, 1.01, 'the tappet covers the stem' ]
];

const BOLT_ORDER = [[ 0, 1 ], [ 0, - 1 ], [ 1, - 1 ], [ - 1, 1 ], [ - 1, - 1 ], [ 1, 1 ], [ 2, 1 ], [ - 2, - 1 ], [ - 2, 1 ], [ 2, - 1 ]]; // [ station along the engine, side ], centre first
const NUMBERS = [ '1', '2', '3', '4', '5', '6', '7', '8', '9', '10' ];
const DEGREES = [ '0°', '180°', '360°' ];

export const figures = [
	{
		id: 'valves',
		title: 'Intake and exhaust valves',
		text: 'Every cylinder breathes through poppet valves, a larger <span class="naz-c3">intake valve</span> that lets the fresh charge in and a smaller <span class="naz-c5">exhaust valve</span> that lets the burnt gas out, and each of them is a round head with a narrow ground face that seals against the cylinder head, on a long stem that ends in a groove by which the valve is held.',
		controls: [],
		build( container ) {

			const P = palette(), { scene, root, camera, control, frame } = stage( { euler: [ 0.32, - 0.45, 0 ] } );
			const centre = new Vector3( - 13, 50, 0 ), X = 23;
			const intake = part( parts.valveGeometry( { head: 16.5, length: 104 } ), P.c3 ), exhaust = part( parts.valveGeometry( { head: 14.5, length: 104 } ), P.c5 );
			intake.position.x = - X;
			exhaust.position.x = X;
			root.add( intake, exhaust );
			// [ text, radius and height of the point named, how far the label sits from the axis and above the point, in millimetres ]
			const names = [[ 'collet groove', 2.3, 99.5, 30, 0 ], [ 'stem', 3, 62, 30, 0 ], [ 'seat face', 14.9, 3.4, 36, 9 ], [ 'head', 16.5, 1.3, 36, - 3 ]];
			return new Figure( container, {
				aspect: 1.4,
				control,
				label: 'An intake valve and a smaller exhaust valve side by side, with the head, seat face, stem and collet groove named',
				draw( f, ctx ) {

					frame( f, 68, centre );
					f.renderScene( scene, camera );
					// the point of each ring around the valve that lies furthest left on screen
					const e = root.matrixWorld.elements, a = Math.atan2( - e[ 8 ], - e[ 0 ] ), cos = Math.cos( a ), sin = Math.sin( a );
					const k = f.height / 136, size = labelSize( 16 ), floor = f.height - size * 0.8;
					for ( const [ text, r, y, out, up ] of names ) {

						const p = place( f, root, camera, - X + r * cos, y, r * sin ), axis = place( f, root, camera, - X, y, 0 );
						callout( ctx, text, p.x, p.y, Math.max( axis.x - out * k, size * 6.6 ), Math.min( Math.max( p.y - up * k, size ), floor ), P.text );

					}

					// the names stand under the heads, and fade when the valves are turned off their feet
					const below = 0.9 * size + 5 * k, i = place( f, root, camera, - X, 0, 0 ), x = place( f, root, camera, X, 0, 0 ), upright = smoothstep( 0.35, 0.7, e[ 5 ] );
					label( ctx, 'intake', i.x, Math.min( i.y + below + 16.5 * k * Math.abs( e[ 9 ] ), floor ), { color: P.c3, size: labelSize( 18 ), alpha: upright } );
					label( ctx, 'exhaust', x.x, Math.min( x.y + below + 14.5 * k * Math.abs( e[ 9 ] ), floor ), { color: P.c5, size: labelSize( 18 ), alpha: upright } );

				}
			} );

		}
	},
	{
		id: 'valve-seat',
		title: 'The valve seat',
		text: 'Seen in section and much enlarged, the <span class="naz-c3">valve</span> closes by pulling its 45 degree face up against a matching face on a hard <span class="naz-c0">seat ring</span> pressed into the head, and as you close it with the slider the gap shrinks to nothing and leaves a narrow band of metal on metal all the way round, which is the only thing that keeps the burning gas in the cylinder.',
		controls: [ 'slider' ],
		build( container, liftEl ) {

			const P = palette(), { scene, root, camera, frame } = stage( { euler: [ 0.1, 0, 0 ], drag: false } );
			const centre = new Vector3( 0, 6.5, 0 ), section = new Section( root );
			const pocket = part( seatPocketGeometry(), IRON ), seat = part( valveSeatGeometry(), P.c0 ), valve = part( parts.valveGeometry( { head: 16.5, length: 104 } ), P.c3 );
			root.add( pocket, seat, valve );
			section.add( pocket, { angle: 45, spacing: 2.2 } ).add( seat, { angle: - 45, spacing: 1.3 } ).add( valve, { angle: 45, spacing: 1.3 } );
			const fig = new Figure( container, {
				aspect: 1.6,
				label: 'A section through a valve head and its seat ring, the valve rising until its angled face meets the seat',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t, lift = 4.2 * ( 1 - t ), size = labelSize( 16 );
					valve.position.y = - lift;
					frame( f, 16.5, centre );
					section.update();
					f.renderScene( scene, camera );
					feather( ctx, f.width, f.height, { left: 30, right: 30, top: 30 } );

					// the band where the two faces touch, on both sides of the cut
					const shut = smoothstep( 0.9, 1, t ), ajar = smoothstep( 0.04, 0.5, lift );
					ctx.save();
					ctx.globalAlpha = shut;
					for ( const side of SIDES ) {

						const a = place( f, root, camera, side * 15.6, 2.7 ), b = place( f, root, camera, side * 13.9, 4.4 );
						line( ctx, a.x, a.y, b.x, b.y, P.c5, 4.5 );

					}

					ctx.restore();
					// the gap, measured square to the faces
					const g0 = place( f, root, camera, - 14.75, 3.55 ), g1 = place( f, root, camera, - 14.75 + lift / 2, 3.55 - lift / 2 ), note = place( f, root, camera, - 18, - 7.4 );
					const mx = ( g0.x + g1.x ) / 2, my = ( g0.y + g1.y ) / 2, lead = withAlpha( P.ink, 0.5 );
					ctx.save();
					ctx.globalAlpha = ajar;
					line( ctx, mx, my, note.x, note.y - size * 0.75, lead, 1 );
					line( ctx, g0.x, g0.y, g1.x, g1.y, P.ink, 1.6 );
					circle( ctx, g0.x, g0.y, 2.6, P.ink );
					circle( ctx, g1.x, g1.y, 2.6, P.ink );
					ctx.restore();
					label( ctx, `gap ${ ( lift * Math.SQRT1_2 ).toFixed( 1 ) } mm`, note.x, note.y, { color: P.text, size, alpha: ajar } );
					ctx.save();
					ctx.globalAlpha = shut;
					line( ctx, g0.x, g0.y, note.x, note.y - size * 0.75, lead, 1 );
					ctx.restore();
					label( ctx, 'sealing band', note.x, note.y, { color: P.c5, size, alpha: shut } );

					const ring = place( f, root, camera, 18.3, 5.6 ), ringAt = place( f, root, camera, 19.5, - 7.4 ), head = place( f, root, camera, 0, 2.5 - lift ), iron = place( f, root, camera, - 23.5, 19 );
					line( ctx, ring.x, ring.y, ringAt.x, ringAt.y - size * 0.75, lead, 1 );
					circle( ctx, ring.x, ring.y, 2.4, P.ink );
					label( ctx, 'seat ring', ringAt.x, ringAt.y, { color: shade( P.c0, 0.8 ), size } );
					label( ctx, 'valve', head.x, head.y, { color: shade( P.c3, 0.8 ), size } );
					label( ctx, 'head', iron.x, iron.y, { color: P.text, size } );

				}
			} );
			fig.slider( liftEl, 't', { label: 'Valve closing', value: 0, color: P.c3, format: ( t ) => `gap ${ ( 4.2 * ( 1 - t ) * Math.SQRT1_2 ).toFixed( 1 ) } millimetres` } );
			return fig;

		}
	},
	{
		id: 'valve-assembly',
		title: 'Fitting a valve',
		text: 'The slider fits one <span class="naz-c3">valve</span> into a slice of the head that has been cut open, where it goes up through its guide, the <span class="naz-c2">spring</span> and its <span class="naz-c0">retainer</span> drop over the stem, the retainer is pressed down so that two small <span class="naz-c5">collets</span> can hook into the groove, and when the spring is let go it pushes the retainer up around them and wedges everything tight, ready for the <span class="naz-c4">tappet</span> that the cam will push on.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), T = TRAIN, { scene, root, camera, control, frame } = stage( { euler: [ 0.16, - 0.42, 0 ] } );
			const train = valveTrain( root, { open: true, colors: { spring: P.c2, retainer: P.c0, collets: P.c5, tappet: P.c4 } } );
			const centre = new Vector3();
			const fig = new Figure( container, {
				aspect: 0.8,
				control,
				label: 'A valve, spring, retainer, collets and tappet being fitted into a cut slice of cylinder head as a slider is moved',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t;
					const up = smoothstep( 0, 0.15, t ), over = smoothstep( 0.15, 0.31, t ), on = smoothstep( 0.31, 0.45, t );
					const pressed = smoothstep( 0.45, 0.55, t ) - smoothstep( 0.73, 0.83, t ), hook = smoothstep( 0.55, 0.73, t ), cover = smoothstep( 0.85, 0.98, t );
					train.valve.position.y = - 62 * ( 1 - up );
					const rest = T.retainer + 78 * ( 1 - on ) - 7 * pressed;
					train.retainer.position.y = rest;
					train.spring.position.y = T.seat + 70 * ( 1 - over );
					train.spring.scale.y = Math.min( 1, ( rest - T.seat ) / T.spring );
					// the collets come down beside the stem, then move in so that their ribs enter the groove
					const near = smoothstep( 0, 0.72, hook ), seated = smoothstep( 0.72, 1, hook );
					for ( let i = 0; i < 2; i ++ ) train.collets[ i ].position.set( SIDES[ i ] * ( 1.5 * ( 1 - seated ) + 26 * ( 1 - near ) ), 92 * ( 1 - near ) * ( 1 - near ), 0 );
					train.tappet.position.y = T.tappet + 108 * ( 1 - cover );

					// the view starts wide, closes in on the collets and opens again for the tappet
					const close = smoothstep( 0.42, 0.53, t ) - smoothstep( 0.8, 0.88, t ), settle = smoothstep( 0.02, 0.2, t ), done = smoothstep( 0.86, 1, t );
					const half = logLerp( 162 + ( 122 - 162 ) * settle + ( 70 - 122 ) * done, 22, close );
					const y = 72 + ( 105 - 72 ) * settle + ( 52 - 105 ) * done;
					centre.set( 7 * ( 1 - close ), y + ( 96 - y ) * close, 0 );
					frame( f, half, centre );
					train.section.update();
					f.renderScene( scene, camera );

					const size = labelSize( 18 );
					for ( const [ from, to, text ] of ASSEMBLY ) {

						const fade = Math.min( smoothstep( from - 0.015, from + 0.025, t ), 1 - smoothstep( to - 0.025, to + 0.015, t ) );
						label( ctx, text, f.width / 2, f.height - size * 1.1, { color: P.text, size, alpha: fade } );

					}

				}
			} );
			fig.slider( sliderEl, 't', { label: 'Assembly', value: 0, color: P.c3, format: ( t ) => `${ Math.round( t * 100 ) } percent assembled` } );
			return fig;

		}
	},
	{
		id: 'valve-spring',
		title: 'The valve spring',
		text: 'Nothing pulls a valve shut except its <span class="naz-c2">spring</span>, which is already squeezed when the valve is closed and pushes back harder the further the valve is opened, so push the valve down with the slider, let go, and watch the spring snap it back onto its seat.',
		controls: [ 'slider' ],
		build( container, pushEl ) {

			const P = palette(), { scene, root, camera, control, frame } = stage( { euler: [ 0.16, - 0.42, 0 ] } );
			const train = valveTrain( root, { colors: { spring: P.c2 } } );
			train.tappet.visible = false;
			const centre = new Vector3( 7, 53, 0 ), TRAVEL = 10, PRELOAD = 240, RATE = 36; // millimetres, newtons, newtons per millimetre
			let speed = 0;
			const fig = new Figure( container, {
				aspect: 1,
				control,
				simulated: true,
				fixedStep: 1 / 240,
				label: 'A valve pushed open against its spring by a slider, springing shut again when released',
				params: { push: 0 },
				step( f, h ) {

					// while the reader holds the slider the valve stays put; once let go, the spring throws it back at its seat
					const slider = f.pushSlider;
					if ( ! slider || slider.dragging ) {

						speed = 0;
						return;

					}

					let x = f.params.push;
					speed += ( - 18 - 70 * x - 5 * speed ) * h; // the spring's preload, its stiffness and a little friction, slowed down enough to watch
					x += speed * h;
					if ( x <= 0 ) {

						// it lands on the seat and bounces a little
						x = 0;
						speed = speed < - 1.2 ? - speed * 0.32 : 0;

					}

					f.params.push = x;
					slider.set( x, true );

				},
				settled: ( f ) => f.params.push === 0 && speed === 0 && ! ( f.pushSlider && f.pushSlider.dragging ),
				draw( f, ctx ) {

					const push = f.params.push, lift = TRAVEL * push;
					train.pose( lift );
					frame( f, 70, centre );
					train.section.update();
					f.renderScene( scene, camera );

					// the force it takes to hold the valve there
					const tip = place( f, root, camera, 0, 104 - lift, 0 ), shown = smoothstep( 0, 0.06, push ), force = PRELOAD + RATE * lift, size = labelSize( 18 );
					ctx.save();
					ctx.globalAlpha = shown;
					arrow( ctx, tip.x, tip.y - 22 - force * 0.085, tip.x, tip.y - 3, P.c5, { width: 5, headWidth: 15, headLength: 14 } );
					ctx.restore();
					label( ctx, `${ Math.round( force / 10 ) * 10 } N`, tip.x + 14, Math.max( tip.y - 20 - force * 0.085, size ), { color: P.c5, size, align: 'left', alpha: shown } );

				}
			} );
			fig.pushSlider = fig.slider( pushEl, 'push', { label: 'Push on the valve', value: 0, color: P.c2, format: ( t ) => `${ ( t * TRAVEL ).toFixed( 1 ) } millimetres open` } );
			return fig;

		}
	},
	{
		id: 'cam-and-tappet',
		title: 'Cam and tappet',
		text: 'The valve is pushed open by a <span class="naz-c1">cam</span>, an egg-shaped lobe on a shaft that turns above the tappet, so that for most of a turn the round back of the lobe slides over the tappet and nothing moves, and then the nose comes round, presses tappet and <span class="naz-c3">valve</span> down against the spring and lets them rise again.',
		controls: [ 'slider' ],
		build( container, turnEl ) {

			const P = palette(), T = TRAIN, { scene, root, camera, control, frame } = stage( { euler: [ 0.14, - 0.5, 0 ] } );
			const train = valveTrain( root, { tower: true } );
			const shaft = parts.camshaftGeometry( { centres: [ 0 ], noses: [ 0 ], base: T.base, lift: T.lift, span: [ - 36, 30 ] } ), cam = new Group();
			cam.add( part( shaft.shaft, P.c1 ), part( shaft.lobes, P.c1 ) );
			cam.position.y = T.cam;
			root.add( cam );
			const centre = new Vector3( 7, 66, 0 );
			const fig = new Figure( container, {
				aspect: 0.9,
				control,
				label: 'A cam lobe turning over a tappet and pushing a valve open against its spring',
				params: { turn: 0.36 },
				draw( f, ctx ) {

					const angle = f.params.turn * TAU, lift = parts.camLift( angle - Math.PI, T.base, T.lift );
					cam.rotation.z = angle;
					train.pose( lift );
					frame( f, 88, centre );
					train.section.update();
					f.renderScene( scene, camera );

					// how far the valve is off its seat
					const a = place( f, root, camera, 20, 0, 0 ), b = place( f, root, camera, 31, 0, 0 ), c = place( f, root, camera, 20, - lift, 0 ), d = place( f, root, camera, 31, - lift, 0 );
					const ink = withAlpha( P.ink, 0.6 ), size = labelSize( 18 );
					line( ctx, a.x, a.y, b.x, b.y, ink, 1.2 );
					line( ctx, c.x, c.y, d.x, d.y, ink, 1.2 );
					line( ctx, ( a.x + b.x ) / 2, ( a.y + b.y ) / 2, ( c.x + d.x ) / 2, ( c.y + d.y ) / 2, P.c3, 2.5 );
					label( ctx, `lift ${ lift.toFixed( 1 ) } mm`, Math.min( b.x + 8, f.width - size * 5.2 ), Math.min( ( b.y + d.y ) / 2, f.height - size ), { color: P.c3, size, align: 'left' } );

				}
			} );
			fig.slider( turnEl, 'turn', { label: 'Cam angle', color: P.c1, format: ( t ) => `${ Math.round( t * 360 ) } degrees` } );
			return fig;

		}
	},
	{
		id: 'cam-profile',
		title: 'The shape of a cam',
		text: 'The outline of the lobe decides how the valve moves, because its <span class="naz-c0">height</span> above the round base sets how far the valve opens and its <span class="naz-c5">width</span> sets for how much of a turn it stays open, and since the tappet is flat the lobe touches it to one side of the centre on the way up and on the way down, which is why the valve starts to move earlier and comes to rest later than the width of the lobe alone would suggest.',
		controls: [ 'slider', 'slider', 'slider' ],
		build( container, liftEl, widthEl, turnEl ) {

			const P = palette(), BASE = TRAIN.base, N = 180, TOP = 13, GREY = '#DADADA';
			const values = new Float32Array( N + 1 ), touch = { lift: 0, offset: 0 }, format = ( v ) => `${ v.toFixed( 1 ) } mm`;
			let drawnLift = NaN, drawnHalf = NaN, open = 0;
			const fig = new Figure( container, {
				aspect: 1.45,
				label: 'The outline of a cam lobe with a flat follower riding on it, beside a plot of the follower\'s lift against the angle of the cam',
				params: { lift: 9, half: 1.08, turn: 0.4 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, { lift, half } = f.params, theta = f.params.turn * TAU;
					if ( lift !== drawnLift || half !== drawnHalf ) {

						// the lift at every two degrees of a turn, worked out again only when the lobe changes
						open = 0;
						for ( let i = 0; i <= N; i ++ ) {

							values[ i ] = parts.camLift( Math.PI - i / N * TAU, BASE, lift, half );
							if ( i < N && values[ i ] > 0.05 ) open += 360 / N;

						}

						drawnLift = lift;
						drawnHalf = half;

					}

					followerContact( Math.PI - theta, BASE, lift, half, touch );
					const s = H / 100, cx = W * 0.25, cy = 32 * s, ground = 88 * s, face = cy + ( BASE + touch.lift ) * s;
					const ink = shade( GREY, 0.55 ), size = labelSize( 16 );

					// the valve stem, its spring and the head they stand on
					ctx.lineWidth = 1.2;
					ctx.fillStyle = STEEL;
					ctx.strokeStyle = shade( STEEL, 0.6 );
					ctx.beginPath();
					ctx.rect( cx - 2.6 * s, face + 2 * s, 5.2 * s, ground - face + 5 * s );
					ctx.fill();
					ctx.stroke();
					coil( ctx, cx, face + 2 * s, cx, ground + 2 * s, { turns: 6, radius: 10 * s, wire: 2.4 * s, lead: 1.5 * s, color: STEEL } );
					ctx.lineWidth = 1.2;
					ctx.fillStyle = IRON;
					ctx.strokeStyle = shade( IRON, 0.6 );
					ctx.beginPath();
					ctx.roundRect( cx - 23 * s, ground, 46 * s, 5 * s, 1.5 * s );
					ctx.fill();
					ctx.stroke();

					// the flat follower
					ctx.fillStyle = P.c2;
					ctx.strokeStyle = shade( P.c2, 0.6 );
					ctx.beginPath();
					ctx.roundRect( cx - 18 * s, face, 36 * s, 5.5 * s, 1.2 * s );
					ctx.fill();
					ctx.stroke();

					// the lobe, turned clockwise by theta from nose up
					ctx.beginPath();
					for ( let i = 0; i <= 120; i ++ ) {

						const a = - Math.PI + i / 120 * TAU, r = parts.camRadius( a, BASE, lift, half ) * s;
						const x = cx + r * Math.sin( theta + a ), y = cy - r * Math.cos( theta + a );
						i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

					}

					ctx.closePath();
					ctx.fillStyle = GREY;
					ctx.fill();
					ctx.strokeStyle = ink;
					ctx.lineWidth = 1.5;
					ctx.stroke();
					ctx.setLineDash( [ 4, 5 ] );
					circle( ctx, cx, cy, BASE * s, null, withAlpha( P.ink, 0.3 ), 1.2 );
					ctx.setLineDash( [] );
					// its width along the base circle, and its height at the nose
					ctx.beginPath();
					ctx.arc( cx, cy, BASE * s, theta - half - Math.PI / 2, theta + half - Math.PI / 2 );
					ctx.strokeStyle = P.c5;
					ctx.lineWidth = 3.5;
					ctx.stroke();
					const nx = Math.sin( theta ), ny = - Math.cos( theta );
					line( ctx, cx + nx * BASE * s, cy + ny * BASE * s, cx + nx * ( BASE + lift ) * s, cy + ny * ( BASE + lift ) * s, P.c0, 3.5 );
					circle( ctx, cx, cy, 7 * s, shade( GREY, 0.92 ), ink, 1.2 );
					circle( ctx, cx, cy, 2.4, P.ink );
					// which way it turns
					ctx.beginPath();
					ctx.arc( cx, cy, 10.5 * s, - Math.PI * 0.82, - Math.PI * 0.2 );
					ctx.strokeStyle = P.c3;
					ctx.lineWidth = 3;
					ctx.stroke();
					const hx = cx + 10.5 * s * Math.cos( - Math.PI * 0.2 ), hy = cy + 10.5 * s * Math.sin( - Math.PI * 0.2 );
					arrow( ctx, hx, hy, hx + 2.6 * s * Math.sin( Math.PI * 0.2 + 0.12 ), hy + 2.6 * s * Math.cos( Math.PI * 0.2 + 0.12 ), P.c3, { width: 0, headWidth: 3 * s, headLength: 2.6 * s } );

					// where the lobe touches the follower
					const tx = cx - touch.offset * s;
					line( ctx, cx, cy, tx, face, withAlpha( P.ink, 0.35 ), 1 );
					circle( ctx, tx, face, 4.5, P.ink, P.paper, 2 );

					// lift against the angle of the cam
					const px = W * 0.54, pw = W * 0.41, py = H * 0.17, ph = H * 0.45, peak = py + ph - ph * lift / TOP;
					line( ctx, px, peak, px + pw, peak, P.c0, 1.5, [ 5, 5 ] );
					line( ctx, px + pw * ( 0.5 - open / 720 ), py + ph + 4, px + pw * ( 0.5 + open / 720 ), py + ph + 4, P.c5, 3.5 );
					plot( ctx, px, py, pw, ph, { values, min: 0, max: TOP, color: P.c2, fill: true, cursor: f.params.turn, format, title: 'lift of the valve' } );
					for ( let i = 0; i <= 2; i ++ ) label( ctx, DEGREES[ i ], px + pw * i / 2, py + ph + size * 1.3, { color: P.muted, size: labelSize( 14 ), weight: 400, halo: 0, align: i === 0 ? 'left' : i === 2 ? 'right' : 'center' } );
					label( ctx, `opens ${ lift.toFixed( 1 ) } mm`, px, py + ph + size * 3.4, { color: shade( P.c0, 0.8 ), size, align: 'left', halo: 0 } );
					label( ctx, `open for ${ Math.round( open ) }° of a turn`, px, py + ph + size * 4.9, { color: P.c5, size, align: 'left', halo: 0 } );

				}
			} );
			fig.slider( liftEl, 'lift', { label: 'Height of the lobe', color: P.c0, map: ( t ) => 5 + 6 * t, unmap: ( v ) => ( v - 5 ) / 6, format: ( t ) => `${ ( 5 + 6 * t ).toFixed( 1 ) } millimetres` } );
			fig.slider( widthEl, 'half', { label: 'Width of the lobe', color: P.c5, map: ( t ) => 0.75 + 0.55 * t, unmap: ( v ) => ( v - 0.75 ) / 0.55, format: ( t ) => `${ Math.round( ( 0.75 + 0.55 * t ) * 2 / DEG ) } degrees` } );
			fig.slider( turnEl, 'turn', { label: 'Cam angle', color: P.c3, format: ( t ) => `${ Math.round( t * 360 ) } degrees` } );
			return fig;

		}
	},
	{
		id: 'camshafts',
		title: 'Two camshafts',
		text: 'With four valves in every cylinder this engine needs sixteen cams, and they are ground side by side on two <span class="naz-c1">camshafts</span>, one lying over the <span class="naz-c3">intake valves</span> and one over the <span class="naz-c5">exhaust valves</span>, with the lobes for each cylinder set at their own angle so that as the shafts turn the cylinders are opened one after another in the order in which they fire.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const { engine, scene, camera, control, frame } = engineStage( { cylinders: 4, castings: false, timing: false, gas: false, plugs: false, flywheel: false }, { euler: [ 0.44, - 0.72, 0 ], half: 290 } );
			const fig = new Figure( container, {
				aspect: 1.15,
				animated: true,
				control,
				label: 'A four-cylinder engine without its castings, the two camshafts opening the valves as the crankshaft turns',
				params: { angle: 0 },
				update: ( f, dt ) => turn( f, dt, 1.6 ),
				draw( f ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );

				}
			} );
			cycleSlider( fig, angleEl, palette().c1 );
			return fig;

		}
	},
	{
		id: 'timing',
		title: 'Timing the camshafts',
		text: 'A toothed belt runs from a small <span class="naz-c4">pulley</span> on the nose of the crankshaft to a pulley of twice the size on each camshaft, so that the camshafts make exactly one turn while the crankshaft makes the two turns of a full cycle, and if you follow the marks on the three pulleys with the slider you will see that they all come back to their pointers together only once in every two turns of the crank.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette();
			const { engine, scene, root, camera, frame } = engineStage( { cylinders: 4, gas: false, plugs: false, flywheel: false }, { euler: [ 0, 0, 0 ], drag: false, half: 266, centre: [ - 26, 147, 0 ] } );
			engine.cut( 'none' );
			const z = engine.timingZ + 12, camY = engine.camY, camX = engine.camX;
			// a mark that turns with its pulley: a spoke with a dot at its end
			const mark = ( f, ctx, object, r0, r1 ) => {

				const a = place( f, object, camera, 0, r0, z ), b = place( f, object, camera, 0, r1, z );
				line( ctx, a.x, a.y, b.x, b.y, P.paper, 6 );
				line( ctx, a.x, a.y, b.x, b.y, P.ink, 2.4 );
				circle( ctx, b.x, b.y, 5, P.ink, P.paper, 2 );

			};

			// a pointer fixed to the engine, aimed down at a pulley's rim
			const pointer = ( f, ctx, x, y ) => {

				const p = place( f, root, camera, x, y, z );
				ctx.beginPath();
				ctx.moveTo( p.x, p.y );
				ctx.lineTo( p.x - 7, p.y - 13 );
				ctx.lineTo( p.x + 7, p.y - 13 );
				ctx.closePath();
				ctx.fillStyle = P.ink;
				ctx.fill();
				ctx.strokeStyle = P.paper;
				ctx.lineWidth = 1.5;
				ctx.stroke();

			};

			const fig = new Figure( container, {
				aspect: 0.86,
				label: 'The front of the engine with its timing belt, and marks on the crankshaft and camshaft pulleys that show the camshafts turning at half the speed of the crankshaft',
				params: { angle: 0 },
				draw( f, ctx ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );

					mark( f, ctx, engine.crank, 4, 14 );
					pointer( f, ctx, 0, 22 );
					for ( let i = 0; i < 2; i ++ ) {

						mark( f, ctx, engine.cams[ i ], 22, 34 );
						pointer( f, ctx, ( i ? - 1 : 1 ) * camX, camY + 44 );

					}

					const turns = f.params.angle / TAU, size = labelSize( 18 ), small = labelSize( 16 );
					const top = place( f, root, camera, - 196, camY, z ), bottom = place( f, root, camera, - 196, 0, z ), x = Math.max( top.x, size * 3.2 );
					label( ctx, 'camshafts', x, top.y - size * 0.65, { color: P.c1, size } );
					label( ctx, `${ ( turns / 2 ).toFixed( 2 ) } turns`, x, top.y + size * 0.65, { color: P.text, size: small } );
					label( ctx, 'crankshaft', x, bottom.y - size * 0.65, { color: P.c2, size } );
					label( ctx, `${ turns.toFixed( 2 ) } turns`, x, bottom.y + size * 0.65, { color: P.text, size: small } );

				}
			} );
			cycleSlider( fig, angleEl, P.c4 );
			return fig;

		}
	},
	{
		id: 'head-assembly',
		title: 'Bolting the head down',
		text: 'The head is sealed to the block by a <span class="naz-c1">gasket</span>, a thin sheet with a hole for every bore, every bolt and every passage that carries coolant between the two castings, and once the head has been lowered onto it the ten long <span class="naz-c5">head bolts</span> are run in and tightened in a spiral that starts in the middle and works outwards, so that the gasket is squeezed evenly and the head is not bent.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), E = ENGINE, { scene, root, camera, control, frame } = stage( { euler: [ 0.5, 0.62, 0 ] } );
			const spots = BOLT_ORDER.map( ( [ station, side ] ) => [ side * 27, station * E.pitch ] ), THICK = 1.6, TALL = 100;
			const block = part( parts.cylinderBlockGeometry( { cylinders: 4, bore: E.bore, deck: E.deck } ), IRON );
			const gasket = part( headGasketGeometry( { bore: E.bore, thickness: THICK, bolts: spots } ), P.c1 );
			const head = part( parts.cylinderHeadGeometry( { cylinders: 4, valves: 4, bore: E.bore } ), IRON );
			const boltG = flangedBoltGeometry( { length: 135 } );
			const bolts = spots.map( ( [ x, z ] ) => {

				const bolt = part( boltG, P.c5 );
				bolt.position.set( x, 0, z );
				root.add( bolt );
				return bolt;

			} );
			root.add( block, gasket, head );
			const centre = new Vector3();
			const fig = new Figure( container, {
				aspect: 1.1,
				control,
				label: 'A head gasket and a cylinder head lowered onto a four-cylinder block, and ten head bolts run in from the middle outwards',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t, laid = smoothstep( 0, 0.18, t ), down = smoothstep( 0.16, 0.42, t ), done = smoothstep( 0.86, 1, t );
					gasket.position.y = E.deck + THICK / 2 + 70 * ( 1 - laid );
					head.position.y = E.deck + THICK + 150 * ( 1 - down );
					for ( let k = 0; k < bolts.length; k ++ ) {

						const run = smoothstep( 0.42 + k * 0.048, 0.56 + k * 0.048, t );
						bolts[ k ].position.y = head.position.y + TALL + 145 * ( 1 - run );
						bolts[ k ].rotation.y = 26 * ( 1 - run ); // it turns its way down the thread

					}

					centre.set( 0, 359 + ( 285 - 359 ) * down + ( 228 - 285 ) * done, 0 );
					frame( f, 356 + ( 292 - 356 ) * down + ( 240 - 292 ) * done, centre );
					f.renderScene( scene, camera );

					// the order in which the bolts go in
					const size = labelSize( 14 );
					for ( let k = 0; k < bolts.length; k ++ ) {

						const shown = smoothstep( 0.42 + k * 0.048, 0.47 + k * 0.048, t ), at = bolts[ k ].position;
						if ( shown <= 0 ) continue;
						const p = place( f, root, camera, at.x, at.y + 26, at.z );
						ctx.save();
						ctx.globalAlpha = shown;
						circle( ctx, p.x, p.y, size * 0.72, P.paper, P.c5, 1.5 );
						ctx.restore();
						label( ctx, NUMBERS[ k ], p.x, p.y + 0.5, { color: P.c5, size, halo: 0, alpha: shown } );

					}


				}
			} );
			fig.slider( sliderEl, 't', { label: 'Assembly', value: 0, color: P.c5, format: ( t ) => `${ Math.round( t * 100 ) } percent assembled` } );
			return fig;

		}
	}
];
