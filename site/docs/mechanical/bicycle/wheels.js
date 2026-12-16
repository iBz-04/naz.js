// Wheels: the tyre and the patch it stands on, the rim, the hub, and the thin spokes in tension
// that hold the three together and carry every load between them.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, Matrix4, Mesh, Shape, Vector3 } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import {
	Figure, HeadlightMaterial, place, Section, getStage, silhouette, tint, parts, palette, withAlpha, shade, label, labelSize, line, circle, arrow, arrowPath, plot, feather,
	smoothstep, clamp
} from 'naz.js/explain';
import { CLINCHER, WHEEL, WheelFrame, balancedTensions, casingAt, elastica, hubTwist, lacing, rimSection, spokeStiffness, squashAt, tyrePatchArea, tyreSink } from 'naz.js/explain/sim';
import { stage, part, callout, STEEL, DARK } from '../../common.js';

const TAU = Math.PI * 2;

// Lengths are millimetres and forces newtons throughout, so stiffness is N/mm and pressure N/mm².
const { rim: RIM_OUTLINE, cell: RIM_CELL, tape: TAPE_OUTLINE, seat: SEAT, flange: FLANGE, flangeThickness: FLANGE_THICKNESS, steel: E_STEEL, alloy: E_ALLOY } = WHEEL;
const { casing: CASING, centre: CASING_CENTRE, half: CASING_HALF, bead: BEAD, tread: TREAD, sidewall: SIDEWALL, liner: LINER, radius: TYRE_RADIUS } = CLINCHER;

// --- geometry ------------------------------------------------------------------------
// The wheel lies in the XY plane with its axle along Z; a point of a ring's cross-section is [ z, radius ].

/**
 * A ring swept from a cross-section: closed outlines carried round the axle, shaded smooth where
 * the outline is smooth and inked along its corners. The cross-section may differ from station to
 * station, so the same ring can be a rigid rim or a tyre flattened where it meets the ground, and
 * it stays a closed solid that a `Section` can cut.
 */
class SweptRing {

	/**
	 * @param {Array<{points: Array<Array<number>>, hole: (boolean|undefined)}>} loops - Outlines of [ z, radius ] pairs; mark the outline of a hollow as a hole.
	 * @param {Object} [o]
	 * @param {string} [o.color]
	 * @param {number|Array<number>} [o.stations=96] - How many cross-sections, evenly spaced, or their angles from the lowest point of the wheel.
	 * @param {number} [o.crease=35] - Corners of the outline sharper than this many degrees are inked.
	 * @param {number} [o.width=1.2] - Line width, CSS px.
	 */
	constructor( loops, { color = '#cccccc', stations = 96, crease = 35, width = 1.2 } = {} ) {

		const angles = typeof stations === 'number' ? Array.from( { length: stations }, ( _, i ) => i * TAU / stations ) : stations, S = angles.length;
		let count = 0;
		for ( const loop of loops ) count += loop.points.length;
		const base = new Float32Array( count * 2 ), source = [], incoming = new Int32Array( count ), outgoing = new Int32Array( count ), creased = [], index = [];
		const limit = Math.cos( crease * Math.PI / 180 );
		let start = 0;
		for ( const loop of loops ) {

			const pts = loop.points, n = pts.length;
			let area = 0;
			for ( let j = 0; j < n; j ++ ) {

				const p = pts[ j ], q = pts[ ( j + 1 ) % n ], o = pts[ ( j + n - 1 ) % n ];
				base[ ( start + j ) * 2 ] = p[ 0 ];
				base[ ( start + j ) * 2 + 1 ] = p[ 1 ];
				area += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];
				const ax = p[ 0 ] - o[ 0 ], ay = p[ 1 ] - o[ 1 ], bx = q[ 0 ] - p[ 0 ], by = q[ 1 ] - p[ 1 ];
				incoming[ start + j ] = source.length;
				source.push( start + j );
				if ( ( ax * bx + ay * by ) / ( Math.hypot( ax, ay ) * Math.hypot( bx, by ) ) < limit ) {

					creased.push( source.length );
					source.push( start + j ); // a corner: one vertex for each of the faces that meet in it

				}

				outgoing[ start + j ] = source.length - 1;

			}

			loop._start = start;
			loop._flip = ( area > 0 ) === !! loop.hole; // faces must look out of the solid and into its hollows
			start += n;

		}

		const V = source.length;
		for ( const loop of loops ) {

			const n = loop.points.length;
			for ( let i = 0; i < S; i ++ ) {

				const i1 = ( i + 1 ) % S;
				for ( let j = 0; j < n; j ++ ) {

					const a = i * V + outgoing[ loop._start + j ], b = i * V + incoming[ loop._start + ( j + 1 ) % n ];
					const c = i1 * V + incoming[ loop._start + ( j + 1 ) % n ], d = i1 * V + outgoing[ loop._start + j ];
					if ( loop._flip ) index.push( a, c, b, a, d, c );
					else index.push( a, b, c, a, c, d );

				}

			}

		}

		this.base = base;
		this.points = new Float32Array( count * 2 ); // the cross-section being laid down, for `shape` to fill
		this.angles = angles;
		this.source = source;
		this.creased = creased;
		this.perStation = V;
		const geometry = this.geometry = new BufferGeometry();
		geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( S * V * 3 ), 3 ).setUsage( DynamicDrawUsage ) );
		geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( S * V * 3 ), 3 ).setUsage( DynamicDrawUsage ) );
		geometry.setIndex( new BufferAttribute( new Uint32Array( index ), 1 ) );
		geometry.userData.creased = true;

		const ink = tint( color, 0.6 );
		const mesh = this.mesh = new Mesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ) );
		mesh.add( silhouette( geometry, { width, color: ink } ) );
		const lines = new LineSegmentsGeometry();
		lines.setPositions( new Float32Array( Math.max( 1, creased.length ) * S * 6 ) );
		lines.attributes.instanceStart.data.setUsage( DynamicDrawUsage );
		this.lines = new LineSegments2( lines, new LineMaterial( { color: ink, linewidth: width * getStage().pixelRatio, worldUnits: false, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2 } ) );
		this.lines.renderOrder = 1;
		mesh.add( this.lines );
		mesh.userData.ink = ink;
		for ( const o of [ mesh, ...mesh.children ] ) o.frustumCulled = false;
		this.sections = [];
		this.update();

	}

	/**
	 * Lays the ring down again.
	 *
	 * @param {function(number, number, Float32Array, Float32Array):void} [shape] - Called for every station with its index, its angle,
	 *     the z, radius pairs to fill and the outlines the ring was made from; without it the ring is the same all the way round.
	 * @return {SweptRing}
	 */
	update( shape = null ) {

		const { base, points, angles, source, perStation: V, geometry } = this, position = geometry.attributes.position.array, S = angles.length;
		for ( let i = 0; i < S; i ++ ) {

			if ( shape ) shape( i, angles[ i ], points, base );
			const from = shape ? points : base, sin = Math.sin( angles[ i ] ), cos = Math.cos( angles[ i ] );
			for ( let v = 0; v < V; v ++ ) {

				const z = from[ source[ v ] * 2 ], r = from[ source[ v ] * 2 + 1 ], o = ( i * V + v ) * 3;
				position[ o ] = r * sin;
				position[ o + 1 ] = - r * cos;
				position[ o + 2 ] = z;

			}

		}

		geometry.attributes.position.needsUpdate = true;
		geometry.computeVertexNormals();
		geometry.attributes.normal.needsUpdate = true;
		const data = this.lines.geometry.attributes.instanceStart.data, out = data.array;
		let m = 0;
		for ( const v of this.creased ) for ( let i = 0; i < S; i ++ ) {

			const a = ( i * V + v ) * 3, b = ( ( i + 1 ) % S * V + v ) * 3;
			for ( let c = 0; c < 3; c ++ ) {

				out[ m + c ] = position[ a + c ];
				out[ m + 3 + c ] = position[ b + c ];

			}

			m += 6;

		}

		data.needsUpdate = true;
		for ( const section of this.sections ) for ( const e of section.entries ) if ( e.mesh === this.mesh ) e.key[ 0 ] = NaN; // its contour must be traced again
		return this;

	}

	/** Has a section cut the ring open, and keeps the cut's outline true when the ring changes shape. */
	cut( section, options ) {

		section.add( this.mesh, options );
		this.sections.push( section );
		return this;

	}

}

// The points of the tyre's outline, each given by where it lies along the casing and how far off it:
// kind 0 is on the arc ( at a length from the crown ), 1 on the tail that runs down inside the hook
// ( at a fraction of the way to the bead ) and 2 on the round end that wraps the bead ( at an angle ).
const TAIL_OUT = 1.6, BEAD_RADIUS = 1.6;
const treadAt = ( l ) => SIDEWALL + ( TREAD - SIDEWALL ) * ( 1 - smoothstep( 9, 17, l ) );

/** @return {Array<Array<number>>} Rows of [ side, kind, parameter, offset ] round the whole outline. */
function tyreSpec() {

	const half = [], grooves = [ 4.2, 8.8 ], depth = 0.9;
	// outer surface from the crown down one side
	const stops = [ 0 ];
	for ( const g of grooves ) stops.push( g - 0.7, g - 0.45, g + 0.45, g + 0.7 );
	for ( let l = 0.9; l < CASING_HALF - 0.4; l += 0.9 ) if ( ! grooves.some( ( g ) => Math.abs( l - g ) < 1.1 ) ) stops.push( l );
	stops.push( CASING_HALF );
	stops.sort( ( a, b ) => a - b );
	for ( const l of stops ) half.push( [ 0, l, treadAt( l ) - ( grooves.some( ( g ) => Math.abs( l - g ) < 0.5 ) ? depth : 0 ) ] );
	for ( const u of [ 0.25, 0.5, 0.75, 1 ] ) half.push( [ 1, u, SIDEWALL + ( BEAD_RADIUS - SIDEWALL ) * u ] );
	for ( const a of [ - 30, - 60, - 90, - 120, - 150 ] ) half.push( [ 2, a * Math.PI / 180, BEAD_RADIUS ] );
	for ( const u of [ 1, 0.75, 0.5, 0.25 ] ) half.push( [ 1, u, - LINER - ( BEAD_RADIUS - LINER ) * u ] );
	for ( let i = 24; i >= 0; i -- ) half.push( [ 0, CASING_HALF * i / 24, - LINER ] );
	// the right side runs from the inside of the crown round the bead to the outside of the crown, the left side back again
	const right = half.slice().reverse(), spec = [];
	for ( let i = 0; i < right.length - 1; i ++ ) spec.push( [ 1, ...right[ i ] ] );
	for ( let i = 0; i < half.length - 1; i ++ ) spec.push( [ - 1, ...half[ i ] ] );
	return spec;

}

const _casing = { flat: 0, radius: CASING }, _at = { z: 0, y: 0, nz: 0, ny: 1 };

/**
 * A point of the right half of a casing and the outward normal there.
 *
 * @param {{flat: number, radius: number}} c - The casing's shape, from `casingAt`.
 * @param {number} squash - What the shape was worked out for, mm.
 * @param {number} kind - 0 on the arc, 1 on the tail, 2 round the bead.
 * @param {number} t - Length from the crown, fraction along the tail, or angle round the bead.
 * @param {{z: number, y: number, nz: number, ny: number}} out - y is measured outwards from the centre of the unloaded arc.
 * @return {Object}
 */
function casingPoint( c, squash, kind, t, out ) {

	const top = CASING - Math.max( 0, squash );
	if ( kind === 0 && t <= c.flat ) {

		out.z = t;
		out.y = top;
		out.nz = 0;
		out.ny = 1;
		return out;

	}

	const a = ( ( kind === 0 ? t : CASING_HALF ) - c.flat ) / c.radius, sin = Math.sin( a ), cos = Math.cos( a );
	const z = c.flat + c.radius * sin, y = top - c.radius + c.radius * cos;
	if ( kind === 0 ) {

		out.z = z;
		out.y = y;
		out.nz = sin;
		out.ny = cos;
		return out;

	}

	const bz = BEAD[ 0 ], by = BEAD[ 1 ] - CASING_CENTRE;
	if ( kind === 2 ) {

		out.nz = Math.cos( t );
		out.ny = Math.sin( t );
		out.z = bz;
		out.y = by;
		return out;

	}

	// the tail: a curve that leaves the arc along its tangent and arrives at the bead heading for the axle
	const z1 = z + TAIL_OUT * cos, y1 = y - TAIL_OUT * sin, z2 = bz, y2 = by + 2, u = t, v = 1 - t;
	out.z = v * v * v * z + 3 * v * v * u * z1 + 3 * v * u * u * z2 + u * u * u * bz;
	out.y = v * v * v * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * by;
	const tz = v * v * ( z1 - z ) + 2 * v * u * ( z2 - z1 ) + u * u * ( bz - z2 ), ty = v * v * ( y1 - y ) + 2 * v * u * ( y2 - y1 ) + u * u * ( by - y2 ), tl = Math.hypot( tz, ty );
	out.nz = - ty / tl;
	out.ny = tz / tl;
	return out;

}

/**
 * Writes one cross-section of the tyre.
 *
 * @param {Array<Array<number>>} spec - From `tyreSpec`.
 * @param {number} squash - How far the ground has pressed in at this station, mm; zero or less leaves the tyre round.
 * @param {Float32Array} pts - Receives z, radius pairs.
 */
function tyreOutline( spec, squash, pts ) {

	casingAt( Math.max( 0, squash ), _casing );
	for ( let i = 0; i < spec.length; i ++ ) {

		const s = spec[ i ], p = casingPoint( _casing, squash, s[ 1 ], s[ 2 ], _at );
		pts[ i * 2 ] = s[ 0 ] * ( p.z + p.nz * s[ 3 ] );
		pts[ i * 2 + 1 ] = CASING_CENTRE + p.y + p.ny * s[ 3 ];

	}

}

// The inner tube lies against the tyre's liner and, between the beads, on the rim tape.
const TUBE_BED = [[ 6.7, 317.5 ], [ 5.8, 316.2 ], [ 5.5, 314 ], [ 5.3, 312.5 ], [ 4.8, 311.8 ], [ 3.7, 310.45 ], [ 2.5, 310.2 ], [ 0, 310.15 ]], TUBE_ARC = 20, TUBE_WALL = 0.9;
const TUBE_POINTS = 2 * TUBE_ARC + 1 + 2 * TUBE_BED.length - 1;

/**
 * Writes one cross-section of the inner tube: its outside, then its inside as the outline of a hollow.
 *
 * @param {number} squash - As for `tyreOutline`.
 * @param {Float32Array} pts - Receives z, radius pairs for both outlines.
 */
function tubeOutline( squash, pts ) {

	casingAt( Math.max( 0, squash ), _casing );
	const n = TUBE_POINTS, reach = CASING_HALF - 1.6;
	let m = 0;
	for ( let i = - TUBE_ARC; i <= TUBE_ARC; i ++ ) {

		const p = casingPoint( _casing, squash, 0, Math.abs( i ) / TUBE_ARC * reach, _at ), side = i < 0 ? 1 : - 1; // from the right round the crown to the left
		pts[ m ++ ] = side * ( p.z - p.nz * ( LINER + 0.12 ) );
		pts[ m ++ ] = CASING_CENTRE + p.y - p.ny * ( LINER + 0.12 );

	}

	for ( let i = 0; i < TUBE_BED.length; i ++ ) {

		pts[ m ++ ] = - TUBE_BED[ i ][ 0 ];
		pts[ m ++ ] = TUBE_BED[ i ][ 1 ];

	}

	for ( let i = TUBE_BED.length - 2; i >= 0; i -- ) {

		pts[ m ++ ] = TUBE_BED[ i ][ 0 ];
		pts[ m ++ ] = TUBE_BED[ i ][ 1 ];

	}

	// the inside: every corner moved in along the bisector of its two edges
	for ( let i = 0; i < n; i ++ ) {

		const o = ( i + n - 1 ) % n, q = ( i + 1 ) % n, x = pts[ i * 2 ], y = pts[ i * 2 + 1 ];
		let ax = x - pts[ o * 2 ], ay = y - pts[ o * 2 + 1 ], bx = pts[ q * 2 ] - x, by = pts[ q * 2 + 1 ] - y;
		const al = Math.hypot( ax, ay ), bl = Math.hypot( bx, by );
		ax /= al;
		ay /= al;
		bx /= bl;
		by /= bl;
		const k = TUBE_WALL / ( 1 + ax * bx + ay * by ), j = n + ( n - 1 - i ); // listed the other way round, as a hollow
		pts[ j * 2 ] = x - ( ay + by ) * k;
		pts[ j * 2 + 1 ] = y + ( ax + bx ) * k;

	}

}

/**
 * A rounded square in the XY plane, centred on the origin.
 *
 * @param {number} size - Across the flats.
 * @param {number} r - Corner radius.
 * @return {Shape}
 */
function roundedSquare( size, r ) {

	const s = new Shape(), h = size / 2;
	s.moveTo( - h + r, - h );
	s.absarc( h - r, - h + r, r, - Math.PI / 2, 0, false );
	s.absarc( h - r, h - r, r, 0, Math.PI / 2, false );
	s.absarc( - h + r, h - r, r, Math.PI / 2, Math.PI, false );
	s.absarc( - h + r, - h + r, r, Math.PI, Math.PI * 1.5, false );
	return s;

}

const THREAD = 0.4536; // a spoke thread has 56 turns to the inch
const BEND = 2.4, SPOKE_END = 1.2; // radius of a spoke's elbow, and how far its thread runs on past the nipple's seat

/**
 * A butted spoke with its elbow and head. The spoke runs along +Y from the origin, where its elbow
 * starts to turn; the elbow turns towards +Z, passes through the flange and ends in the head.
 *
 * @param {number} length - From the origin to the nipple's seat.
 * @param {number} [segments=10]
 * @param {boolean} [threaded=false] - Model the rolled thread at the rim end, for a close view.
 * @return {BufferGeometry}
 */
function spokeGeometry( length, segments = 10, threaded = false ) {

	const reach = FLANGE_THICKNESS + 1.1, circle = [], ink = [], end = length + SPOKE_END;
	if ( threaded ) {

		// the thread stands a little proud of the wire it was rolled from, and is drawn as one helix
		const turns = Math.floor( 9.2 / THREAD ), r = 1.12;
		for ( let i = 0; i < turns * segments; i ++ ) {

			const a0 = i / segments * TAU, a1 = ( i + 1 ) / segments * TAU, y0 = end - 0.3 - turns * THREAD + i / segments * THREAD;
			ink.push( r * Math.sin( a0 ), y0, r * Math.cos( a0 ), r * Math.sin( a1 ), y0 + THREAD / segments, r * Math.cos( a1 ) );

		}

	}

	const tip = threaded ? [[ 1, end - 10 ], [ 1.1, end - 9.6 ], [ 1.1, end - 0.25 ], [ 0.85, end ]] : [[ 1, end ]];
	for ( let i = 0; i < 8; i ++ ) circle.push( [ BEND + Math.cos( i / 8 * TAU ), Math.sin( i / 8 * TAU ) ] );
	const elbow = parts.revolveArc( circle, 0, Math.PI / 2, 6 ).applyMatrix4( new Matrix4().makeBasis( new Vector3( 0, 0, - 1 ), new Vector3( - 1, 0, 0 ), new Vector3( 0, 1, 0 ) ) ).translate( 0, BEND, BEND );
	return parts.assemble( [
		parts.revolve( [[ 0, BEND ], [ 1, BEND ], [ 1, 40 ], [ 0.9, 48 ], [ 0.9, length - 52 ], [ 1, length - 44 ], ...tip, [ 0, end ]], segments ),
		elbow,
		parts.revolve( [[ 0, BEND ], [ 1, BEND ], [ 1, reach ], [ 1.9, reach ], [ 1.9, reach + 0.4 ], [ 1.2, reach + 1 ], [ 0, reach + 1 ]], segments ).rotateX( Math.PI / 2 )
	], ink );

}

/**
 * A spoke nipple along Y: the cone under its head sits on the origin, the head is above it inside
 * the rim, and the barrel with its four wrench flats hangs below.
 *
 * @return {BufferGeometry}
 */
function nippleGeometry() {

	return parts.assemble( [
		parts.revolve( [[ 0, - 5.6 ], [ 1.6, - 5.6 ], [ 2, - 5.2 ], [ 2, 0.2 ], [ 3.1, 1.2 ], [ 3.1, 2.6 ], [ 2.6, 3.1 ], [ 0, 3.1 ]], 20 ),
		parts.extrude( roundedSquare( 3.3, 0.5 ), 5.4, { chamfer: 0.3, curveSegments: 4 } ).rotateX( - Math.PI / 2 ).translate( 0, - 8.1, 0 )
	] );

}

/**
 * A slender valve along Y, its locking ring resting on the origin: the stem below runs through the
 * rim into the tube, and above are the threaded stem, the valve core and its cap.
 *
 * @return {BufferGeometry}
 */
function valveGeometry() {

	return parts.revolve( [
		[ 0, - 10 ], [ 3, - 10 ], [ 3, 0 ], [ 4.6, 0 ], [ 4.9, 0.4 ], [ 4.9, 1.8 ], [ 4.6, 2.2 ], [ 3, 2.2 ], [ 3, 22 ], [ 2.4, 22.6 ], [ 2.4, 27 ], [ 1.6, 27.6 ], [ 1.6, 30.5 ],
		[ 2.3, 30.5 ], [ 2.3, 33.4 ], [ 1.9, 34 ], [ 0, 34 ]
	], 24 );

}

const BALL = 2.38, BALL_CIRCLE = 9.3, BALL_OUT = 6.4; // a 3/16 inch ball, the radius of the circle the balls run on and how far outboard of the flange it lies

/**
 * One end of a hub shell, about Z with the middle of its flange on the origin and the bearing
 * outboard of it on +Z: the flange with its spoke holes, and the cup the balls run in.
 *
 * @param {number} phase - Angle of the first spoke hole, radians.
 * @return {BufferGeometry}
 */
function hubEndGeometry( phase ) {

	const cup = [];
	for ( const a of [ 0, - 30, - 60, - 90, - 110 ] ) cup.push( [ BALL_CIRCLE + ( BALL + 0.07 ) * Math.cos( a * Math.PI / 180 ), BALL_OUT + ( BALL + 0.07 ) * Math.sin( a * Math.PI / 180 ) ] );
	const shell = parts.revolve( [
		[ 6.8, - 6 ], [ 10.2, - 6 ], [ 10.2, - 4.6 ], [ 11.4, - 3.2 ], [ 13.5, - 1.6 ], [ 13.5, 1.6 ], [ 14.3, 2.4 ], [ 14.3, 9.2 ], [ 13.5, 10 ], [ 12.2, 10 ], [ 11.9, 8.2 ],
		...cup, [ 6.8, 3.3 ], [ 6.8, - 6 ]
	], 64 ).rotateX( Math.PI / 2 );
	const flange = new Shape();
	flange.absarc( 0, 0, 23.4, 0, TAU, false );
	flange.holes.push( parts.circlePath( 0, 0, 13.5 ) );
	for ( let k = 0; k < 16; k ++ ) flange.holes.push( parts.circlePath( FLANGE * Math.cos( phase + k * TAU / 16 ), FLANGE * Math.sin( phase + k * TAU / 16 ), 1.3 ) );
	return parts.assemble( [ shell, parts.extrude( flange, FLANGE_THICKNESS, { chamfer: 0.5, curveSegments: 48 } ) ], [], true );

}

/**
 * What is screwed onto one end of the axle, about Z and measured from the middle of the flange:
 * the cone the balls run on, a washer and the locknut that the fork end bears against.
 *
 * @return {{cone: BufferGeometry, nut: BufferGeometry}}
 */
function axleEndGeometry() {

	const race = [];
	for ( const a of [ 200, 180, 150, 120 ] ) race.push( [ BALL_CIRCLE + ( BALL + 0.07 ) * Math.cos( a * Math.PI / 180 ), BALL_OUT + ( BALL + 0.07 ) * Math.sin( a * Math.PI / 180 ) ] );
	const cone = parts.revolve( [[ 4.5, 3.6 ], [ 6.2, 3.6 ], ...race, [ 8.4, 9.3 ], [ 8.4, 11 ], [ 4.5, 11 ], [ 4.5, 3.6 ]], 40 ).rotateX( Math.PI / 2 );
	const hexagon = new Shape();
	for ( let i = 0; i < 6; i ++ ) i === 0 ? hexagon.moveTo( 8.6, 0 ) : hexagon.lineTo( 8.6 * Math.cos( i * TAU / 6 ), 8.6 * Math.sin( i * TAU / 6 ) );
	hexagon.closePath();
	hexagon.holes.push( parts.circlePath( 0, 0, 4.5 ) );
	const nut = parts.assemble( [
		parts.revolve( [[ 4.5, 11 ], [ 7.6, 11 ], [ 7.6, 12 ], [ 4.5, 12 ], [ 4.5, 11 ]], 40 ).rotateX( Math.PI / 2 ),
		parts.extrude( hexagon, 3, { chamfer: 0.5, curveSegments: 24 } ).translate( 0, 0, 13.5 )
	] );
	return { cone, nut };

}

const LOCKNUT = 15; // from the middle of a flange to the outer face of its locknut

/** A ring of bearing balls about Z. */
function ballsGeometry() {

	const profile = [], balls = [];
	for ( let i = 0; i <= 10; i ++ ) profile.push( [ BALL * Math.sin( i / 10 * Math.PI ), - BALL * Math.cos( i / 10 * Math.PI ) ] );
	for ( let i = 0; i < 10; i ++ ) balls.push( parts.revolve( profile, 16 ).translate( BALL_CIRCLE * Math.cos( i * TAU / 10 ), BALL_CIRCLE * Math.sin( i * TAU / 10 ), BALL_OUT ) );
	return parts.assemble( balls );

}

const _made = /*@__PURE__*/ new Map();

/**
 * Makes a geometry once and hands the same one out to every wheel that asks for it.
 *
 * @param {string} key
 * @param {function():BufferGeometry} make
 * @return {BufferGeometry}
 */
function once( key, make ) {

	if ( ! _made.has( key ) ) _made.set( key, make() );
	return _made.get( key );

}

const GREY = '#A4A4A4', RUBBER = '#5B5B5B', BUTYL = '#8A8A8A', CLOTH = '#C9C2B4', BALLS = '#ECECEC';
const _x = /*@__PURE__*/ new Vector3(), _y = /*@__PURE__*/ new Vector3(), _z = /*@__PURE__*/ new Vector3();

/**
 * Lays an object whose own Y axis runs along a spoke between two points.
 *
 * @param {Object3D} object - Its matrix is set directly.
 * @param {Array<number>|Vector3} from - Where the object's origin goes.
 * @param {number} dx - The direction of its Y axis; need not be of unit length.
 * @param {number} dy
 * @param {number} dz
 * @param {number} towards - Sign of the axle direction that its Z axis leans to.
 * @param {number} [stretch=1] - Scale along Y.
 */
function layAlong( object, from, dx, dy, dz, towards, stretch = 1 ) {

	_y.set( dx, dy, dz ).normalize();
	_z.set( 0, 0, towards ).addScaledVector( _y, - towards * _y.z ).normalize();
	_x.crossVectors( _y, _z );
	object.matrix.makeBasis( _x, _y.multiplyScalar( stretch ), _z );
	object.matrix.setPosition( from[ 0 ], from[ 1 ], from[ 2 ] );
	object.matrixAutoUpdate = false;
	object.matrixWorldNeedsUpdate = true;

}

/**
 * A thin part in one colour with only its outline inked, for spokes that are a few pixels wide.
 *
 * @param {BufferGeometry} geometry
 * @param {string} color
 * @return {Mesh}
 */
function wire( geometry, color ) {

	const mesh = new Mesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ) );
	mesh.add( silhouette( geometry, { width: 0.9, color: tint( color, 0.62 ) } ) );
	mesh.userData.ink = tint( color, 0.62 );
	return mesh;

}

/**
 * A whole bicycle wheel: rim, rim tape, tube and tyre as rings, a hub on its axle and bearings,
 * and spokes laced between them with a nipple each.
 *
 * @param {Object} P - The palette.
 * @param {Object} [o]
 * @param {number} [o.cross=3] - Lacing pattern; zero is radial.
 * @param {number} [o.left=35] - Distance of each flange from the rim's plane.
 * @param {number} [o.right=35]
 * @param {boolean} [o.individual=false] - Give every spoke and nipple a mesh of its own, so that they can be coloured and moved one by one.
 * @param {boolean} [o.tyre=true]
 * @param {number|Array<number>} [o.stations=120] - Cross-sections round the rings.
 * @return {Object} `root` holds everything, `turning` what goes round with the hub's shell; `spokes` is the lacing,
 *     each with its `mesh` and `nipple` when they are individual; `rim`, `tyre`, `tube` and `tape` are the rings.
 */
function buildWheel( P, { cross = 3, left = 35, right = 35, individual = false, tyre: shod = true, stations = 120 } = {} ) {

	const root = new Group(), turning = new Group(), still = new Group(), cage = new Group();
	root.add( still, turning, cage );
	const wheel = { root, turning, still, cage, left, right, cross, spec: null, tyre: null, tube: null, tape: null };

	wheel.rim = new SweptRing( [ { points: RIM_OUTLINE }, { points: RIM_CELL, hole: true } ], { color: P.c3, stations } );
	still.add( wheel.rim.mesh );
	if ( shod ) {

		const spec = wheel.spec = tyreSpec(), round = new Float32Array( spec.length * 2 ), tube = new Float32Array( TUBE_POINTS * 4 ), pairs = ( a ) => Array.from( { length: a.length / 2 }, ( _, i ) => [ a[ i * 2 ], a[ i * 2 + 1 ] ] );
		tyreOutline( spec, 0, round );
		tubeOutline( 0, tube );
		wheel.tape = new SweptRing( [ { points: TAPE_OUTLINE } ], { color: CLOTH, stations } );
		wheel.tube = new SweptRing( [ { points: pairs( tube.subarray( 0, TUBE_POINTS * 2 ) ) }, { points: pairs( tube.subarray( TUBE_POINTS * 2 ) ), hole: true } ], { color: BUTYL, stations } );
		wheel.tyre = new SweptRing( [ { points: pairs( round ) } ], { color: RUBBER, stations } );
		still.add( wheel.tape.mesh, wheel.tube.mesh, wheel.tyre.mesh );

	}

	// the hub: two ends that carry the flanges and bearings, a barrel between them, and the axle with its cones
	const ends = wheel.ends = [ part( once( 'end-', () => hubEndGeometry( 0 ).rotateY( Math.PI ) ), P.c0 ), part( once( 'end+', () => hubEndGeometry( Math.PI / 16 ) ), P.c0 ) ];
	const barrel = wheel.barrel = part( once( 'barrel', () => parts.revolve( [[ 6.8, - 0.5 ], [ 10.2, - 0.5 ], [ 10.2, 0.5 ], [ 6.8, 0.5 ], [ 6.8, - 0.5 ]], 64 ).rotateX( Math.PI / 2 ) ), P.c0 );
	const axle = wheel.axle = part( once( 'axle', () => parts.revolve( [[ 2.6, - 0.5 ], [ 4.5, - 0.5 ], [ 4.5, 0.5 ], [ 2.6, 0.5 ], [ 2.6, - 0.5 ]], 40 ).rotateX( Math.PI / 2 ) ), GREY );
	const fittings = once( 'fittings', axleEndGeometry ), ballsG = once( 'balls', ballsGeometry );
	wheel.cones = [ part( once( 'cone-', () => fittings.cone.clone().rotateY( Math.PI ) ), DARK ), part( fittings.cone, DARK ) ];
	wheel.nuts = [ part( once( 'nut-', () => fittings.nut.clone().rotateY( Math.PI ) ), STEEL ), part( fittings.nut, STEEL ) ];
	wheel.balls = [ part( once( 'balls-', () => ballsG.clone().rotateY( Math.PI ) ), BALLS ), part( ballsG, BALLS ) ];
	turning.add( ...ends, barrel );
	still.add( axle, ...wheel.cones, ...wheel.nuts );
	cage.add( ...wheel.balls );

	const valve = wheel.valve = part( once( 'valve', valveGeometry ), STEEL );
	const va = ( 16.5 ) * TAU / 32; // between two spokes, opposite the first
	valve.position.set( 298.7 * Math.cos( va ), 298.7 * Math.sin( va ), 0 );
	valve.rotation.z = va + Math.PI / 2;
	turning.add( valve );

	const spokes = wheel.spokes = lacing( { cross, left, right } ), nippleG = once( 'nipple', nippleGeometry );
	const spokeG = ( s ) => once( `spoke${ Math.round( s.length * 20 ) }`, () => spokeGeometry( s.length ) );

	if ( individual ) {

		for ( const s of spokes ) {

			s.made = s.length;
			s.mesh = wire( spokeG( s ), GREY );
			s.nipple = part( nippleG, P.c5, { silhouettes: false } );
			turning.add( s.mesh, s.nipple );

		}

	} else {

		const wires = [], nipples = [], holder = new Group();
		for ( const s of spokes ) {

			layAlong( holder, s.hub, s.dir[ 0 ], s.dir[ 1 ], s.dir[ 2 ], s.outside ? - s.side : s.side );
			wires.push( spokeG( s ).clone().applyMatrix4( holder.matrix ) );
			layAlong( holder, s.rim, s.dir[ 0 ], s.dir[ 1 ], s.dir[ 2 ], 1 );
			nipples.push( nippleG.clone().applyMatrix4( holder.matrix ) );

		}

		wheel.wires = wire( parts.assemble( wires ), GREY );
		wheel.nipples = part( parts.assemble( nipples ), P.c5 );
		turning.add( wheel.wires, wheel.nipples );

	}

	/**
	 * Moves the flanges, and with them the bearings, the ends of the axle and the spokes.
	 *
	 * @param {number} l - Distance of the left flange from the rim's plane.
	 * @param {number} r
	 */
	wheel.setFlanges = ( l, r ) => {

		wheel.left = l;
		wheel.right = r;
		const z = [ - l, r ];
		for ( let e = 0; e < 2; e ++ ) for ( const m of [ ends[ e ], wheel.cones[ e ], wheel.nuts[ e ], wheel.balls[ e ] ] ) m.position.z = z[ e ];
		barrel.scale.z = l + r - 11.6;
		barrel.position.z = ( r - l ) / 2;
		axle.scale.z = l + r + 2 * LOCKNUT + 11;
		axle.position.z = ( r - l ) / 2;
		if ( individual ) {

			lacing( { cross, left: l, right: r }, spokes );
			wheel.pose();

		}

	};

	/**
	 * Lays the individual spokes and nipples between hub and rim.
	 *
	 * @param {WheelFrame} [frame] - Moves the rim ends by the displacements of this solved structure.
	 * @param {number} [gain=1] - Draws those displacements this many times larger.
	 * @param {number} [twist=0] - Turns the hub ends by this angle about the axle, radians.
	 */
	wheel.pose = ( frame = null, gain = 1, twist = 0 ) => {

		const co = Math.cos( twist ), si = Math.sin( twist );
		for ( const s of spokes ) {

			const u = frame ? frame.u : null, i = s.j * 6;
			_from[ 0 ] = s.hub[ 0 ] * co - s.hub[ 1 ] * si;
			_from[ 1 ] = s.hub[ 0 ] * si + s.hub[ 1 ] * co;
			_from[ 2 ] = s.hub[ 2 ];
			_to[ 0 ] = s.rim[ 0 ] + ( u ? u[ i ] * gain : 0 );
			_to[ 1 ] = s.rim[ 1 ] + ( u ? u[ i + 1 ] * gain : 0 );
			_to[ 2 ] = s.rim[ 2 ] + ( u ? u[ i + 2 ] * gain : 0 );
			const dx = _to[ 0 ] - _from[ 0 ], dy = _to[ 1 ] - _from[ 1 ], dz = _to[ 2 ] - _from[ 2 ];
			layAlong( s.mesh, _from, dx, dy, dz, s.outside ? - s.side : s.side, Math.hypot( dx, dy, dz ) / s.made );
			layAlong( s.nipple, _to, dx, dy, dz, 1 );

		}

	};

	/**
	 * Colours one individual spoke.
	 *
	 * @param {number} j
	 * @param {Color} color
	 */
	wheel.paint = ( j, color ) => {

		const mesh = spokes[ j ].mesh;
		mesh.material.color.copy( color );
		mesh.children[ 0 ].material.uniforms.color.value.copy( color ).multiplyScalar( 0.42 );

	};

	/**
	 * Cuts the wheel open with a section.
	 *
	 * @param {Section} section
	 * @param {Array<number>} [whole] - Spokes to leave alone, when every spoke has a mesh of its own.
	 * @return {Section}
	 */
	wheel.cut = ( section, whole = [] ) => {

		wheel.rim.cut( section, { angle: 45, spacing: 1.6 } );
		if ( wheel.tyre ) {

			wheel.tape.cut( section, { angle: - 45, spacing: 0.7 } );
			wheel.tube.cut( section, { angle: 45, spacing: 1 } );
			wheel.tyre.cut( section, { angle: - 45, spacing: 1.4 } );

		}

		section.add( axle, { angle: 45, spacing: 1.8 } );
		for ( let e = 0; e < 2; e ++ ) {

			section.add( ends[ e ], { angle: - 45, spacing: 2.4 } );
			section.add( wheel.cones[ e ], { angle: 45, spacing: 1.4 } );
			section.add( wheel.nuts[ e ], { angle: - 45, spacing: 1.4 } );
			section.add( wheel.balls[ e ], { angle: 45, spacing: 1 } );

		}

		section.add( barrel, { angle: - 45, spacing: 2.4 } );
		section.add( valve, { angle: 45, spacing: 1.2 } );
		// The spokes are too thin for a cut face to tell anything: they simply end at the cut.
		const planes = [ section.plane ], clip = ( o ) => {

			if ( ! o.material ) return;
			o.material.clippingPlanes = planes;
			o.material.clipping = true;

		};

		if ( individual ) for ( const s of spokes ) {

			if ( whole.includes( s.j ) ) continue;
			s.mesh.traverse( clip );
			s.nipple.traverse( clip );

		} else {

			section.add( wheel.nipples, { angle: - 45, spacing: 0.9 } );
			wheel.wires.traverse( clip );

		}

		return section;

	};

	/**
	 * Turns the wheel on its bearings.
	 *
	 * @param {number} angle - Radians.
	 */
	wheel.turn = ( angle ) => {

		turning.rotation.z = angle;
		cage.rotation.z = angle * ( 1 + BALL / BALL_CIRCLE * Math.SQRT1_2 ) / 2; // the balls roll between a cone that stands still and a cup that turns

	};

	wheel.setFlanges( left, right );
	return wheel;

}

const _from = [ 0, 0, 0 ], _to = [ 0, 0, 0 ];

// --- what the figures share ------------------------------------------------------------

const EARTH = '#D8D4CA';
const _n = /*@__PURE__*/ new Vector3(), _m = /*@__PURE__*/ new Matrix4();
const _pane = { width: 0, height: 0, top: 0 }, _a = { x: 0, y: 0 }, _b = { x: 0, y: 0 }, _c = { x: 0, y: 0 }, _flat = { flat: 0, radius: 0 };

/**
 * Angles for the stations of a ring, close together near one place and far apart elsewhere, so
 * that a close view of that place shows a round ring without the whole of it being finely made.
 *
 * @param {number} at - Angle from the lowest point of the wheel, radians.
 * @param {number} [span=0.4] - Half the stretch that is finely made.
 * @param {number} [fine=0.02] - Spacing there.
 * @param {number} [coarse=0.09] - Spacing far away.
 * @return {Array<number>}
 */
function stationsNear( at, span = 0.4, fine = 0.02, coarse = 0.09 ) {

	const steps = [];
	let sum = 0;
	for ( let d = - Math.PI; d < Math.PI; ) {

		const step = fine + ( coarse - fine ) * smoothstep( span, span * 2.5, Math.abs( d ) );
		steps.push( step );
		d += step;
		sum += step;

	}

	let a = at - Math.PI;
	return steps.map( ( step ) => {

		const here = a;
		a += step * TAU / sum;
		return here;

	} );

}

/** How squarely a direction of the model faces the viewer: 1 straight at them, 0 edge on. */
const facing = ( root, x, y, z ) => _n.set( x, y, z ).applyQuaternion( root.quaternion ).z;

/**
 * A slab of ground along X whose top is the plane y = 0.
 *
 * @param {number} length
 * @param {number} width
 * @param {number} [thickness=7]
 * @return {BufferGeometry}
 */
function groundGeometry( length, width, thickness = 7 ) {

	return parts.extrude( parts.polygon( [[ - length / 2, - thickness ], [ length / 2, - thickness ], [ length / 2, 0 ], [ - length / 2, 0 ]] ), width, { chamfer: 0.8 } );

}

/**
 * An arrow with a rim of paper round it, so that it reads over parts of its own colour.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {Object} shape - As for `arrow`.
 */
function inked( ctx, x0, y0, x1, y1, color, shape ) {

	if ( Math.hypot( x1 - x0, y1 - y0 ) < 1 ) return;
	arrowPath( ctx, x0, y0, x1, y1, shape );
	ctx.lineWidth = 3;
	ctx.strokeStyle = palette().paper;
	ctx.stroke();
	arrow( ctx, x0, y0, x1, y1, color, shape );

}

/**
 * Colours the spokes of a wheel by how their tension has changed.
 *
 * @param {Object} P - The palette.
 * @return {function(Object, number, number, number):number} Call with the wheel, the spoke, its change of tension and
 *     the change that deserves the full colour; returns the strength of the colour, -1 to 1.
 */
function tensionPainter( P ) {

	const grey = new Color( GREY ), gain = new Color( P.c3 ), loss = new Color( P.c1 ), c = new Color();
	return ( wheel, j, change, scale ) => {

		const t = clamp( change / scale, - 1, 1 ), k = Math.pow( Math.abs( t ), 0.6 );
		wheel.paint( j, c.copy( grey ).lerp( t > 0 ? gain : loss, k ) );
		return t;

	};

}

/**
 * A soft stroke along every spoke whose tension has changed, wide where the change is large.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width: number, height: number}} f
 * @param {Object} wheel
 * @param {Camera} camera
 * @param {Float64Array} tension
 * @param {Float64Array} rest
 * @param {number} scale - The change that deserves the widest stroke, N.
 * @param {Object} P - The palette.
 * @param {number} [twist=0] - How far the hub ends of the spokes have been turned, radians.
 */
function glow( ctx, f, wheel, camera, tension, rest, scale, P, twist = 0 ) {

	const co = Math.cos( twist ), si = Math.sin( twist ), k = Math.min( 1, f.width / 600 );
	for ( const s of wheel.spokes ) {

		const t = clamp( ( tension[ s.j ] - rest[ s.j ] ) / scale, - 1, 1 );
		if ( Math.abs( t ) < 0.02 ) continue;
		place( f, wheel.turning, camera, s.hub[ 0 ] * co - s.hub[ 1 ] * si, s.hub[ 0 ] * si + s.hub[ 1 ] * co, s.hub[ 2 ], _a );
		place( f, wheel.turning, camera, s.rim[ 0 ], s.rim[ 1 ], s.rim[ 2 ], _b );
		ctx.globalAlpha = 0.16 + 0.3 * Math.abs( t );
		line( ctx, _a.x, _a.y, _b.x, _b.y, t > 0 ? P.c3 : P.c1, ( 2.5 + 7 * Math.abs( t ) ) * k );

	}

	ctx.globalAlpha = 1;

}

/**
 * A sprocket in the XY plane, for a chain of half-inch pitch.
 *
 * @param {number} teeth
 * @return {BufferGeometry}
 */
function sprocketGeometry( teeth ) {

	const R = 12.7 / ( 2 * Math.sin( Math.PI / teeth ) ), seat = 4.1, tip = R + 3, s = new Shape(), half = Math.PI / teeth, w = 0.9 / tip;
	for ( let i = 0; i < teeth; i ++ ) {

		const a = i * TAU / teeth, cx = R * Math.cos( a ), cy = R * Math.sin( a );
		for ( let k = 0; k <= 6; k ++ ) {

			const g = a + Math.PI + ( 1 - k / 3 ) * 1.15, x = cx + seat * Math.cos( g ), y = cy + seat * Math.sin( g );
			i === 0 && k === 0 ? s.moveTo( x, y ) : s.lineTo( x, y );

		}

		s.lineTo( tip * Math.cos( a + half - w ), tip * Math.sin( a + half - w ) );
		s.lineTo( tip * Math.cos( a + half + w ), tip * Math.sin( a + half + w ) );

	}

	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, 17.6 ) );
	return parts.extrude( s, 1.8, { chamfer: 0.3 } );

}

/**
 * The splined body that sprockets slide onto, about Z from z = 0 to z = 1, to be scaled to its length.
 *
 * @return {BufferGeometry}
 */
function freehubGeometry() {

	const s = new Shape();
	for ( let i = 0; i < 72; i ++ ) {

		const r = Math.floor( i / 4 ) % 2 === 0 ? 17.5 : 16.5, a = i * TAU / 72;
		i === 0 ? s.moveTo( r, 0 ) : s.lineTo( r * Math.cos( a ), r * Math.sin( a ) );
		const next = Math.floor( ( i + 1 ) / 4 ) % 2 === 0 ? 17.5 : 16.5;
		if ( next !== r ) s.lineTo( next * Math.cos( a + TAU / 144 ), next * Math.sin( a + TAU / 144 ) );

	}

	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, 9.6 ) );
	return parts.extrude( s, 1 ).translate( 0, 0, 0.5 );

}

const newtons = ( v ) => `${ Math.round( v ) } N`;

// --- figures -------------------------------------------------------------------------

export const figures = [
	{
		id: 'wheel-whole',
		title: 'A bicycle wheel',
		text: 'A bicycle wheel is a <span class="naz-c0">hub</span> that turns on bearings round a fixed axle, a <span class="naz-c3">rim</span> that carries the tyre, and a few dozen thin steel spokes that pull the two towards each other through the <span class="naz-c5">nipples</span> they are screwed into, and you can drag it round or cut it open through the axle to see how the parts fit.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 0.62, 0 ] } ), wheel = buildWheel( P ), centre = new Vector3( 0, 0, 0 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			let cut = 0;
			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				control: s.control,
				label: 'A spoked bicycle wheel turning on its hub, whole or cut in half through the axle',
				params: { angle: 0, view: 0 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle - dt * 0.7 ) % ( TAU * 20 );
					cut += ( f.params.view - cut ) * ( 1 - Math.exp( - dt * 6 ) );

				},
				draw( f ) {

					if ( ! f.playing ) cut = f.params.view;
					wheel.turn( f.params.angle );
					section.enabled = cut > 0.002;
					section.local.constant = ( 1 - cut ) * 350; // the cut comes in from the side
					s.frame( f, 372, centre );
					section.update();
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'Whole', 'Cut open' ], { label: 'Wheel view' } );
			return fig;

		}
	},
	{
		id: 'wheel-tyre',
		title: 'The tyre and the rim',
		text: 'Cut across, the outside of the wheel is a hollow <span class="naz-c3">rim</span> of aluminium whose two hooks hold the wire beads of the tyre, a casing of rubbered cloth that is thin and limp at the sides and thick only where its tread meets the road, and inside it a rubber tube that holds the air, which is what really carries the bicycle, since the casing has no stiffness of its own and only keeps the air in its place.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.16, - 1.02, 0 ] } ), wheel = buildWheel( P, { stations: stationsNear( 0 ) } ), centre = new Vector3( 0, - 321.5, 0 );
			wheel.turn( Math.PI / 32 ); // the cut passes between two spokes
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			// [ name, z, radius, colour ] of what the leaders point at, on the cut face
			const names = [
				[ 'tread', - 3, TYRE_RADIUS - 1.1, P.text ], [ 'casing', 12.9, CASING_CENTRE + 1, P.text ], [ 'bead', 7.7, 312.7, P.text ],
				[ 'inner tube', - 11.3, CASING_CENTRE - 3, P.text ], [ 'rim tape', - 2, 309.75, P.text ], [ 'rim', 11.3, 305.5, P.c3 ]
			];
			return new Figure( container, {
				aspect: 1.12,
				control: s.control,
				label: 'A cross-section of a bicycle tyre on its rim, with the tread, casing, beads, inner tube, rim tape and rim named',
				draw( f, ctx ) {

					s.frame( f, 30.5, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					const alpha = smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) ), mid = place( f, s.root, s.camera, 0, - CASING_CENTRE, 0, _c ).x, reach = f.width * 0.3;
					for ( const [ text, z, r, color ] of names ) {

						const p = place( f, s.root, s.camera, 0, - r, z, _a ), right = p.x > mid;
						callout( ctx, text, p.x, p.y, right ? Math.max( p.x + 14, mid + reach ) : Math.min( p.x - 14, mid - reach ), p.y - f.height * 0.03, color, alpha );

					}

					const air = place( f, s.root, s.camera, 0, - CASING_CENTRE - 1, 0, _a );
					label( ctx, 'air', air.x, air.y, { color: P.muted, size: labelSize( 16 ), alpha } );

				}
			} );

		}
	},
	{
		id: 'wheel-patch',
		title: 'The contact patch',
		text: 'Under a load the tyre flattens against the road until the flat <span class="naz-c1">patch</span> is large enough for the air pressing on it to carry that load, so the area of the patch is simply the load divided by the pressure, and a heavier rider or a softer tyre makes the wheel sink further, the sides of the casing bulge more and the patch grow longer and wider.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, pressureEl ) {

			const P = palette(), s = stage( { euler: [ 0.16, - 1.02, 0 ] } ), wheel = buildWheel( P, { stations: stationsNear( 0, 0.42, 0.013, 0.1 ) } ), centre = new Vector3( 0, - TYRE_RADIUS + 19, 0 );
			wheel.turn( Math.PI / 32 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			const ground = part( groundGeometry( 300, 120 ), EARTH );
			ground.position.y = - TYRE_RADIUS;
			section.add( ground, { angle: 45, spacing: 3 } );
			s.root.add( wheel.root, ground );
			let sink = 0;
			const squash = ( angle ) => Math.cos( angle ) > 0.5 ? squashAt( sink, angle ) : 0;
			const tyre = ( i, angle, pts ) => tyreOutline( wheel.spec, squash( angle ), pts ), tube = ( i, angle, pts ) => tubeOutline( squash( angle ), pts );
			const settle = ( f ) => {

				sink = tyreSink( f.params.load, f.params.pressure );
				wheel.root.position.y = - sink;
				wheel.tyre.update( tyre );
				wheel.tube.update( tube );

			};

			const orange = shade( P.c1, 0.92 );
			const fig = new Figure( container, {
				aspect: 1.18,
				control: s.control,
				label: 'A loaded tyre cut across where it stands on the road, and the outline of its contact patch seen from below',
				params: { load: 450, pressure: 5 },
				onParam: settle,
				draw( f, ctx ) {

					const top = Math.round( f.height * 0.7 ), size = labelSize( 16 );
					_pane.top = 0;
					_pane.width = f.width;
					_pane.height = top;
					s.frame( _pane, 33, centre );
					section.update();
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );

					// the patch from below, to scale: its half-width at each place along the tyre is the flat part of the casing there
					const area = tyrePatchArea( sink ), reach = Math.acos( ( TYRE_RADIUS - sink ) / TYRE_RADIUS ), half = ( TYRE_RADIUS - sink ) * Math.tan( reach );
					const scale = Math.min( f.width * 0.92 / 185, ( f.height - top ) * 0.42 / 22 ), cx = f.width / 2, cy = top + ( f.height - top ) * 0.36, steps = 40;
					ctx.beginPath();
					for ( let side = 1; side >= - 1; side -= 2 ) for ( let k = 0; k <= steps; k ++ ) {

						const phi = ( side > 0 ? k / steps * 2 - 1 : 1 - k / steps * 2 ) * reach, x = ( TYRE_RADIUS - sink ) * Math.tan( phi ), w = casingAt( squashAt( sink, phi ), _flat ).flat;
						side > 0 && k === 0 ? ctx.moveTo( cx + x * scale, cy - w * scale ) : ctx.lineTo( cx + x * scale, cy - side * w * scale );

					}

					ctx.closePath();
					ctx.fillStyle = withAlpha( P.c1, 0.28 );
					ctx.fill();
					ctx.strokeStyle = orange;
					ctx.lineWidth = 1.6;
					ctx.stroke();
					const width = 2 * casingAt( sink, _flat ).flat;
					label( ctx, `the patch from below: ${ Math.round( half * 2 ) } mm long and ${ Math.round( width ) } mm wide`, cx, cy + 22 * scale + size * 0.9, { color: P.text, size, halo: 0 } );
					label( ctx, `${ Math.round( f.params.load ) } N ÷ ${ f.params.pressure.toFixed( 1 ) } bar = ${ ( area / 100 ).toFixed( 1 ) } cm²`, size, size * 1.3, { color: orange, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `the wheel sinks ${ sink.toFixed( 1 ) } mm`, size, size * 1.3 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the wheel', map: ( t ) => 150 + Math.round( t * 85 ) * 10, unmap: ( v ) => ( v - 150 ) / 850, format: ( t ) => `${ 150 + Math.round( t * 85 ) * 10 } newtons`, color: P.c1 } );
			fig.slider( pressureEl, 'pressure', { label: 'Tyre pressure', map: ( t ) => 2.5 + Math.round( t * 55 ) / 10, unmap: ( v ) => ( v - 2.5 ) / 5.5, format: ( t ) => `${ ( 2.5 + t * 5.5 ).toFixed( 1 ) } bar`, color: P.c3 } );
			settle( fig );
			return fig;

		}
	},
	{
		id: 'wheel-hub',
		title: 'The hub',
		text: 'The <span class="naz-c0">hub</span> is a shell with a flange at each end, drilled with a hole for every spoke, and it turns on two rings of steel balls that roll between cups pressed into the shell and cones screwed onto the axle, which is clamped in the fork by its locknuts and never turns at all.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.95, 0 ] } ), wheel = buildWheel( P, { tyre: false, stations: 48 } ), centre = new Vector3( 0, 0, 0 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			// [ name, height above the axle, place along it, where the name goes from there in figure widths, colour ]
			const names = [
				[ 'flange', 21.5, 35, - 0.02, - 0.15, P.c0 ], [ 'shell', 8.5, - 10, 0.07, - 0.16, P.c0 ], [ 'balls', - 9.3, 41.4, - 0.1, 0.1, P.text ],
				[ 'cone', 6.4, 43.6, - 0.12, - 0.11, P.text ], [ 'locknut', - 7, 48.6, 0.02, 0.16, P.text ], [ 'axle', - 3.6, - 22, - 0.02, 0.17, P.text ]
			];
			let cut = 0;
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				control: s.control,
				label: 'A hub turning on its axle, whole or cut open to show the cones and the balls',
				params: { angle: 0, view: 1 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle - dt * 0.9 ) % ( TAU * 20 );
					cut += ( f.params.view - cut ) * ( 1 - Math.exp( - dt * 6 ) );

				},
				draw( f, ctx ) {

					if ( ! f.playing ) cut = f.params.view;
					wheel.turn( f.params.angle );
					section.enabled = cut > 0.002;
					section.local.constant = ( 1 - cut ) * 70;
					s.frame( f, 52, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					feather( ctx, f.width, f.height, { left: f.width * 0.1, right: f.width * 0.1, top: f.height * 0.1, bottom: f.height * 0.1 } );
					const alpha = smoothstep( 0.9, 1, cut ) * smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) );
					for ( const [ text, y, z, dx, dy, color ] of names ) {

						const p = place( f, s.root, s.camera, 0, y, z, _a );
						callout( ctx, text, p.x, p.y, p.x + dx * f.width, p.y + dy * f.width, color, alpha );

					}

				}
			} );
			fig.segmented( viewEl, 'view', [ 'Whole', 'Cut open' ], { label: 'Hub view' } );
			return fig;

		}
	},
	{
		id: 'wheel-spoke',
		title: 'Pushing and pulling a spoke',
		text: 'A spoke is a steel wire two millimetres thick and nearly three hundred long, and such a slender thing is useless when you <span class="naz-c1">push</span> on its ends, because it bows aside under about the weight of two bottles of water and then carries nothing more, but when you <span class="naz-c3">pull</span> on it the same wire holds a quarter of a tonne while growing only a millimetre longer.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const P = palette(), LENGTH = 292, AREA = Math.PI, stiffness = E_STEEL * AREA / LENGTH, buckling = Math.PI ** 2 * E_STEEL * ( Math.PI / 4 ) / LENGTH ** 2; // a 2 mm wire: its area is pi and its second moment pi / 4
			const shape = new Float32Array( 2 * 65 ), grey = new Color( GREY ), tone = new Color(), push = new Color( P.c1 ), pull = new Color( P.c3 );
			const fig = new Figure( container, {
				aspect: typeof window !== 'undefined' && window.innerWidth < 500 ? 1.7 : 2.3,
				label: 'A spoke held between two pins, bowing aside when its ends are pushed together and staying straight when they are pulled apart',
				params: { force: 0.5 },
				draw( f, ctx ) {

					const v = f.params.force, pushing = clamp( ( 0.5 - v ) * 2, 0, 1 ), pulling = clamp( ( v - 0.5 ) * 2, 0, 1 ), size = labelSize( 16 ), big = labelSize( 18 );
					const x0 = f.width * 0.15, span = f.width * 0.6, y = f.height * 0.68, mm = span / LENGTH;
					const shortening = 0.17 * pushing * pushing, multiple = elastica( shortening, shape ), tension = 2500 * pulling;
					const force = pushing > 0 ? Math.min( buckling * multiple, stiffness * shortening * LENGTH ) : tension, stretch = tension / stiffness;
					const x1 = x0 + span * ( 1 - shortening ) + stretch * mm, ink = P.ink;

					// what holds the spoke: a bracket on the left that stays put, and a block on the right that slides on a rail
					ctx.fillStyle = '#DCDCDC';
					ctx.strokeStyle = shade( '#DCDCDC', 0.6 );
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.roundRect( x0 - 34, y - 26, 22, 64, 4 );
					ctx.roundRect( x0 - 16, y - 11, 24, 22, 5 );
					ctx.fill();
					ctx.stroke();
					line( ctx, x0 + span * 0.72, y + 30, f.width - 10, y + 30, withAlpha( ink, 0.35 ), 1.2 );
					ctx.fillStyle = '#DCDCDC';
					ctx.beginPath();
					ctx.roundRect( x1 - 8, y - 11, 30, 22, 5 );
					ctx.roundRect( x1 + 2, y + 11, 20, 19, 3 );
					ctx.fill();
					ctx.stroke();

					// the spoke itself, in its exact shape
					tone.copy( grey ).lerp( pushing > 0 ? push : pull, Math.min( 1, Math.max( pushing, pulling ) * 3 ) );
					const colour = `#${ tone.getHexString() }`, length = ( x1 - x0 ) / ( shape[ 128 ] || 1 );
					ctx.beginPath();
					for ( let i = 0; i <= 64; i ++ ) i === 0 ? ctx.moveTo( x0, y ) : ctx.lineTo( x0 + shape[ i * 2 ] * length, y - shape[ i * 2 + 1 ] * length );
					ctx.lineWidth = 5.4;
					ctx.strokeStyle = shade( colour, 0.6 );
					ctx.stroke();
					ctx.lineWidth = 3;
					ctx.strokeStyle = colour;
					ctx.stroke();
					circle( ctx, x0, y, 4.2, '#F4F4F4', ink, 1.2 );
					circle( ctx, x1, y, 4.2, '#F4F4F4', ink, 1.2 );

					// the force on the sliding block
					const reach = 12 + ( f.width - x0 - span - 60 ) * ( pushing > 0 ? force / 2500 : pulling ), thick = { width: 6, headWidth: 15, headLength: 13 };
					if ( pushing > 0 ) inked( ctx, x1 + 24 + Math.max( reach, 22 * Math.min( 1, pushing * 8 ) ), y, x1 + 24, y, P.c1, thick );
					else if ( pulling > 0 ) inked( ctx, x1 + 24, y, x1 + 24 + reach, y, P.c3, thick );

					const what = pushing > 0 ? `pushed with ${ force.toFixed( force < 10 ? 1 : 0 ) } N` : pulling > 0 ? `pulled with ${ Math.round( tension ) } N` : 'left alone';
					label( ctx, what, size, size * 1.3, { color: pushing > 0 ? shade( P.c1, 0.92 ) : pulling > 0 ? P.c3 : P.text, size: big, align: 'left' } );
					const then = pushing > 0 ? `its ends are ${ ( shortening * LENGTH ).toFixed( shortening * LENGTH < 10 ? 1 : 0 ) } mm closer together` : pulling > 0 ? `it is ${ stretch.toFixed( 2 ) } mm longer` : `${ LENGTH } mm long and 2 mm thick`;
					label( ctx, then, size, size * 1.3 + big * 1.4, { color: P.text, size, align: 'left' } );

				}
			} );
			fig.slider( forceEl, 'force', { label: 'Force on the spoke', format: ( t ) => t < 0.5 ? `pushing, ${ Math.round( ( 0.5 - t ) * 200 ) } percent` : `pulling, ${ Math.round( ( t - 0.5 ) * 200 ) } percent`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'wheel-nipple',
		title: 'Tightening the spokes',
		text: 'So a wheel is built to keep every spoke pulled tight: the threaded end of each one is screwed into a <span class="naz-c5">nipple</span> that bears on the inside of the <span class="naz-c3">rim</span>, and turning the nipples with the slider draws the spokes in, stretches them by a fraction of a millimetre and squeezes the rim a little smaller, until each of them pulls on the rim with about the weight of a large person.',
		controls: [ 'slider' ],
		build( container, turnsEl ) {

			const P = palette(), s = stage( { euler: [ 0.14, - 1.0, 0 ] } ), wheel = buildWheel( P, { individual: true, stations: stationsNear( Math.PI, 0.3, 0.015, 0.1 ) } );
			const spoke = wheel.spokes[ 8 ], d = spoke.dir, flat = Math.hypot( d[ 0 ], d[ 1 ] ), normal = new Vector3( - d[ 1 ] / flat, d[ 0 ] / flat, 0 ); // the spoke that stands straight up
			const section = new Section( s.root, { normal, constant: - ( normal.x * spoke.rim[ 0 ] + normal.y * spoke.rim[ 1 ] ) } );
			wheel.turning.remove( spoke.mesh );
			spoke.mesh = part( spokeGeometry( spoke.length, 24, true ), GREY );
			wheel.turning.add( spoke.mesh );
			wheel.cut( section, [ 8 ] );
			section.add( spoke.nipple, { angle: - 45, spacing: 0.9 } );
			s.root.add( wheel.root );
			wheel.pose();
			const centre = new Vector3( 0, SEAT - 3.5, 0 ), grey = new Color( GREY ), blue = new Color( P.c3 ), rim = rimSection();
			const give = 1 / spokeStiffness( spoke.length ) + wheel.spokes.length * SEAT / ( TAU * E_ALLOY * rim.area ); // mm of nipple travel for each newton: the spoke stretches and the rim shrinks
			const fig = new Figure( container, {
				aspect: 1.3,
				control: s.control,
				label: 'A nipple in the rim cut in half, drawing the threaded end of a spoke in as it is turned',
				params: { turns: 0.4 },
				draw( f, ctx ) {

					const travel = f.params.turns * THREAD, tension = travel / give;
					layAlong( spoke.mesh, spoke.hub, d[ 0 ], d[ 1 ], d[ 2 ], spoke.outside ? - spoke.side : spoke.side, ( spoke.length + travel ) / spoke.length );
					layAlong( spoke.nipple, spoke.rim, d[ 0 ], d[ 1 ], d[ 2 ], 1 );
					spoke.nipple.matrix.multiply( _m.makeRotationY( - f.params.turns * TAU ) );
					spoke.mesh.material.color.copy( grey ).lerp( blue, clamp( tension / 1400, 0, 1 ) );
					s.frame( f, 13.5, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					feather( ctx, f.width, f.height, { bottom: f.height * 0.12 } );

					const size = labelSize( 16 ), big = labelSize( 18 ), alpha = smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) );
					let p = place( f, s.root, s.camera, 0, SEAT - 8.5, - 1.9, _a );
					callout( ctx, 'nipple', p.x, p.y, p.x + f.width * 0.12, p.y + f.height * 0.04, P.c5, alpha );
					p = place( f, s.root, s.camera, 0, SEAT - 13.5, - 2.3, _a );
					callout( ctx, 'spoke', p.x, p.y, p.x + f.width * 0.12, p.y + f.height * 0.04, P.text, alpha );
					p = place( f, s.root, s.camera, 0, SEAT + 5, 11.2, _a );
					callout( ctx, 'rim', p.x, p.y, p.x - f.width * 0.1, p.y + f.height * 0.1, P.c3, alpha );
					label( ctx, `${ f.params.turns.toFixed( 2 ) } turns: each spoke pulls with ${ newtons( tension ) }`, size, size * 1.3, { color: P.c3, size: big, align: 'left' } );
					label( ctx, `spoke ${ ( tension / spokeStiffness( spoke.length ) ).toFixed( 2 ) } mm longer, rim ${ ( travel - tension / spokeStiffness( spoke.length ) ).toFixed( 2 ) } mm smaller`, size, size * 1.3 + big * 1.4, { color: P.text, size, align: 'left', alpha: smoothstep( 420, 470, f.width ) } );

				}
			} );
			fig.slider( turnsEl, 'turns', { label: 'Turns of every nipple', map: ( t ) => t * 2.4, unmap: ( v ) => v / 2.4, format: ( t ) => `${ ( t * 2.4 ).toFixed( 1 ) } turns`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'wheel-load',
		title: 'Carrying the load',
		text: 'When the wheel is loaded the hub does not hang from the spokes above it: the ground pushes the bottom of the rim up towards the hub, so the few spokes standing over the contact patch <span class="naz-c1">lose</span> part of their tension while all the others <span class="naz-c3">gain</span> only a little, and no spoke is ever pushed, because losing tension is something a tight spoke can do and a slack one cannot, and as the wheel rolls each spoke takes its turn at the bottom, which the plot follows for the one that is marked.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, turnEl ) {

			const P = palette(), s = stage( { euler: [ 0.05, - 0.32, 0 ] } ), wheel = buildWheel( P, { individual: true, stations: stationsNear( 0, 0.3, 0.03, 0.07 ) } );
			const frame = new WheelFrame( wheel.spokes ), paint = tensionPainter( P ), ground = part( groundGeometry( 640, 170, 9 ), EARTH ), centre = new Vector3( 0, - 30, 0 ), MARK = 0;
			ground.position.y = - TYRE_RADIUS;
			s.root.add( wheel.root, ground );
			wheel.pose();
			const unit = new Float32Array( 181 ), trace = new Float32Array( 181 );
			for ( let i = 0; i <= 180; i ++ ) unit[ i ] = frame.clear().load( - Math.PI / 2 + i / 180 * TAU, 1 ).solve().tension[ MARK ] - frame.rest[ MARK ];
			let sink = 0;
			const squash = ( angle ) => Math.cos( angle ) > 0.5 ? squashAt( sink, angle ) : 0;
			const tyre = ( i, angle, pts ) => tyreOutline( wheel.spec, squash( angle ), pts ), tube = ( i, angle, pts ) => tubeOutline( squash( angle ), pts );
			const settle = ( f, key ) => {

				if ( key === 'turn' ) return;
				sink = tyreSink( f.params.load, 6 );
				wheel.root.position.y = - sink;
				wheel.tyre.update( tyre );
				wheel.tube.update( tube );
				for ( let i = 0; i <= 180; i ++ ) trace[ i ] = frame.rest[ MARK ] + unit[ i ] * f.params.load;

			};

			const thick = { width: 7, headWidth: 18, headLength: 16 };
			let turnSlider = null;
			const fig = new Figure( container, {
				aspect: 0.86,
				animated: true,
				control: s.control,
				label: 'A loaded wheel rolling along, its spokes coloured by how their tension has changed, above a plot of the tension in one spoke through a turn',
				params: { load: 800, turn: 0.05 },
				onParam: settle,
				update( f, dt ) {

					f.params.turn = ( f.params.turn + dt * 0.1 ) % 1;
					if ( turnSlider ) turnSlider.set( f.params.turn, true );

				},
				draw( f, ctx ) {

					const load = f.params.load, turn = f.params.turn, top = Math.round( f.width * 0.97 ), size = labelSize( 16 );
					wheel.turn( - turn * TAU );
					frame.clear().load( - Math.PI / 2 + turn * TAU, load ).solve();
					let low = Infinity, high = - Infinity;
					for ( let j = 0; j < frame.count; j ++ ) {

						paint( wheel, j, frame.tension[ j ] - frame.rest[ j ], 380 );
						low = Math.min( low, frame.tension[ j ] );
						high = Math.max( high, frame.tension[ j ] );

					}

					_pane.top = 0;
					_pane.width = f.width;
					_pane.height = top;
					s.frame( _pane, 392, centre );
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );
					glow( ctx, _pane, wheel, s.camera, frame.tension, frame.rest, 380, P );

					// the load comes down through the hub and the ground pushes back on the tyre
					const k = load / 1500 * 62, scale = Math.min( 1, f.width / 600 );
					thick.width = 7 * scale;
					thick.headWidth = 18 * scale;
					thick.headLength = 16 * scale;
					place( _pane, s.root, s.camera, 0, - sink + 22 + k, 0, _a );
					place( _pane, s.root, s.camera, 0, - sink + 22, 0, _b );
					ctx.globalAlpha = smoothstep( 0, 60, load );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS - 12 - k, 0, _a );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS - 12, 0, _b );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					ctx.globalAlpha = 1;
					const mark = wheel.spokes[ MARK ];
					place( _pane, wheel.turning, s.camera, mark.rim[ 0 ] * 0.93, mark.rim[ 1 ] * 0.93, 0, _a );
					circle( ctx, _a.x, _a.y, 8 * scale, null, P.c4, 2.2 );

					label( ctx, `load ${ newtons( load ) }`, size, size * 1.2, { color: P.c5, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `slackest ${ newtons( low ) }`, f.width - size, size * 1.2, { color: shade( P.c1, 0.92 ), size, align: 'right' } );
					label( ctx, `tightest ${ newtons( high ) }`, f.width - size, size * 2.6, { color: P.c3, size, align: 'right' } );
					const x = 58, y = top + size * 1.7, w = f.width - x - size * 1.2, h = f.height - y - size * 0.8;
					plot( ctx, x, y, w, h, { values: trace, min: 350, max: 1150, color: P.c4, lineWidth: 2.2, cursor: turn, format: newtons, title: 'tension in the marked spoke through one turn' } );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the wheel', map: ( t ) => Math.round( t * 150 ) * 10, unmap: ( v ) => v / 1500, format: ( t ) => `${ Math.round( t * 150 ) * 10 } newtons`, color: P.c5 } );
			turnSlider = fig.slider( turnEl, 'turn', { label: 'Turn of the wheel', format: ( t ) => `${ Math.round( t * 360 ) } degrees`, color: P.c4 } );
			settle( fig );
			return fig;

		}
	},
	{
		id: 'wheel-lacing',
		title: 'Radial and crossed spokes',
		text: 'Spokes that run straight out from the hub have no leverage about the axle, so when the chain or a disc brake puts a <span class="naz-c2">torque</span> on such a hub it turns a long way inside the rim before the spokes lean enough to resist, which is why driven wheels are laced with crossed spokes that leave the flange almost along its edge, half of them leaning each way, so that the hub hardly turns before one half <span class="naz-c3">tightens</span> and the other <span class="naz-c1">slackens</span> to pass the torque on to the rim.',
		controls: [ 'slider', 'segmented' ],
		build( container, torqueEl, lacingEl ) {

			const P = palette(), s = stage( { euler: [ 0.05, - 0.3, 0 ] } ), paint = tensionPainter( P ), centre = new Vector3( 0, 0, 0 );
			const wheels = [ 0, 3 ].map( ( cross ) => buildWheel( P, { cross, individual: true, stations: 96 } ) ), rest = new Float64Array( 32 ).fill( 1000 ), tension = new Float64Array( 32 );
			for ( const wheel of wheels ) s.root.add( wheel.root );
			const names = [ 'radial spokes', 'spokes crossed three times' ];
			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A wheel whose hub is twisted by a torque, laced with radial spokes or with crossed ones',
				params: { torque: 40, lacing: 0 },
				draw( f, ctx ) {

					const wheel = wheels[ f.params.lacing ], torque = f.params.torque, twist = hubTwist( wheel.spokes, rest, torque * 1000, tension );
					wheels[ 0 ].root.visible = f.params.lacing === 0;
					wheels[ 1 ].root.visible = f.params.lacing === 1;
					wheel.ends[ 0 ].rotation.z = wheel.ends[ 1 ].rotation.z = twist;
					wheel.pose( null, 1, twist );
					let low = Infinity, high = - Infinity;
					for ( let j = 0; j < 32; j ++ ) {

						paint( wheel, j, tension[ j ] - rest[ j ], 400 );
						low = Math.min( low, tension[ j ] );
						high = Math.max( high, tension[ j ] );

					}

					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 366, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					glow( ctx, _pane, wheel, s.camera, tension, rest, 400, P, twist );

					// the torque on the hub, as an arrow bent round the axle, and how far the hub has turned
					const o = place( _pane, s.root, s.camera, 0, 0, 0, _c ), unit = place( _pane, s.root, s.camera, 0, 100, 0, _a ), r = ( o.y - unit.y ) * 0.62, sweep = 0.5 + 2.4 * torque / 100, size = labelSize( 16 );
					const present = smoothstep( 0, 6, torque );
					ctx.globalAlpha = present;
					ctx.beginPath();
					ctx.arc( o.x, o.y, r, - Math.PI / 2 + sweep / 2, - Math.PI / 2 - sweep / 2 + 0.16, true );
					ctx.lineWidth = Math.max( 3, f.width * 0.009 );
					ctx.strokeStyle = P.paper;
					ctx.lineWidth += 3;
					ctx.stroke();
					ctx.strokeStyle = P.c2;
					ctx.lineWidth -= 3;
					ctx.stroke();
					const tip = - Math.PI / 2 - sweep / 2, hx = o.x + r * Math.cos( tip + 0.2 ), hy = o.y + r * Math.sin( tip + 0.2 );
					inked( ctx, hx, hy, hx + r * 0.22 * Math.sin( tip + 0.1 ), hy - r * 0.22 * Math.cos( tip + 0.1 ), P.c2, { width: 0, headWidth: Math.max( 11, f.width * 0.03 ), headLength: r * 0.22 } );
					ctx.globalAlpha = 1;

					label( ctx, `${ Math.round( torque ) } N m on the hub, ${ names[ f.params.lacing ] }`, size, size * 1.2, { color: P.c2, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `the hub has turned ${ ( twist * 180 / Math.PI ).toFixed( twist > 0.02 ? 1 : 2 ) }° inside the rim`, size, size * 1.2 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );
					label( ctx, `tightest ${ newtons( high ) }`, size, f.height - size * 2.4, { color: P.c3, size, align: 'left' } );
					label( ctx, `slackest ${ newtons( low ) }`, size, f.height - size * 1.1, { color: shade( P.c1, 0.92 ), size, align: 'left' } );

				}
			} );
			fig.slider( torqueEl, 'torque', { label: 'Torque on the hub', map: ( t ) => Math.round( t * 100 ), unmap: ( v ) => v / 100, format: ( t ) => `${ Math.round( t * 100 ) } newton metres`, color: P.c2 } );
			fig.segmented( lacingEl, 'lacing', [ 'Radial', 'Crossed' ], { label: 'Lacing pattern' } );
			return fig;

		}
	},
	{
		id: 'wheel-lateral',
		title: 'Pushed from the side',
		text: 'Seen from the front the spokes of the two flanges lean towards each other like the legs of a trestle, and that lean is all that holds the rim against a <span class="naz-c5">push from the side</span>, which <span class="naz-c3">tightens</span> the spokes of one flange and <span class="naz-c1">slackens</span> those of the other near the ground and bends the rim out of its plane there, drawn eight times larger than it is, so setting the flanges further apart with the second slider makes the wheel stiffer sideways.',
		controls: [ 'slider', 'slider' ],
		build( container, forceEl, spreadEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 1.2, 0 ] } ), wheel = buildWheel( P, { individual: true, stations: 96 } ), frame = new WheelFrame( wheel.spokes ), paint = tensionPainter( P );
			const ground = part( groundGeometry( 420, 300, 9 ), EARTH ), centre = new Vector3( 0, - 14, 0 ), GAIN = 8, o = [ 0, 0, 0, 0 ];
			ground.position.y = - TYRE_RADIUS;
			s.root.add( wheel.root, ground );
			// carries a ring's outline along with the rim where it has moved and twisted
			const bend = ( i, angle, pts, base ) => {

				const a = angle - Math.PI / 2;
				frame.at( a, o );
				const radial = ( o[ 0 ] * Math.cos( a ) + o[ 1 ] * Math.sin( a ) ) * GAIN, lateral = o[ 2 ] * GAIN, twist = o[ 3 ] * GAIN;
				for ( let k = 0; k < base.length; k += 2 ) {

					pts[ k ] = base[ k ] - ( base[ k + 1 ] - SEAT ) * twist + lateral;
					pts[ k + 1 ] = base[ k + 1 ] + base[ k ] * twist + radial;

				}

			};

			let moved = 0;
			const settle = ( f, key ) => {

				if ( key === 'spread' ) {

					wheel.setFlanges( f.params.spread, f.params.spread );
					frame.build();

				}

				frame.clear().load( - Math.PI / 2, 0, 0, f.params.force ).solve();
				moved = frame.at( - Math.PI / 2, o )[ 2 ];
				for ( const ring of [ wheel.rim, wheel.tape, wheel.tube, wheel.tyre ] ) ring.update( bend );
				wheel.pose( frame, GAIN );
				for ( let j = 0; j < frame.count; j ++ ) paint( wheel, j, frame.tension[ j ] - frame.rest[ j ], 260 );

			};

			const thick = { width: 7, headWidth: 18, headLength: 16 };
			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A wheel seen almost from the front, its rim pushed sideways at the ground and its spokes coloured by their change of tension',
				params: { force: 200, spread: 35 },
				onParam: settle,
				draw( f, ctx ) {

					const force = f.params.force, size = labelSize( 16 ), scale = Math.min( 1, f.width / 600 );
					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 372, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					glow( ctx, _pane, wheel, s.camera, frame.tension, frame.rest, 260, P );
					thick.width = 7 * scale;
					thick.headWidth = 18 * scale;
					thick.headLength = 16 * scale;
					const z = moved * GAIN, reach = 30 + force / 300 * 110;
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS + 16, z - 16 - reach, _a );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS + 16, z - 16, _b );
					ctx.globalAlpha = smoothstep( 0, 15, force );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					ctx.globalAlpha = 1;
					const lean = Math.asin( Math.abs( wheel.spokes[ 0 ].dir[ 2 ] ) ) * 180 / Math.PI;
					label( ctx, `${ newtons( force ) } from the side moves the rim ${ moved.toFixed( 1 ) } mm`, size, size * 1.2, { color: P.c5, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `flanges ${ Math.round( f.params.spread * 2 ) } mm apart, spokes leaning ${ lean.toFixed( 1 ) }°`, size, size * 1.2 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );
					label( ctx, `stiffness ${ force > 0 ? Math.round( force / moved ) : '–' } N/mm`, size, size * 1.2 + labelSize( 18 ) * 1.4 + size * 1.4, { color: P.text, size, align: 'left', alpha: smoothstep( 0, 15, force ) } );

				}
			} );
			fig.slider( forceEl, 'force', { label: 'Push from the side', map: ( t ) => Math.round( t * 30 ) * 10, unmap: ( v ) => v / 300, format: ( t ) => `${ Math.round( t * 30 ) * 10 } newtons`, color: P.c5 } );
			fig.slider( spreadEl, 'spread', { label: 'Distance between the flanges', map: ( t ) => 16 + Math.round( t * 28 ), unmap: ( v ) => ( v - 16 ) / 28, format: ( t ) => `${ ( 16 + Math.round( t * 28 ) ) * 2 } millimetres`, color: P.c0 } );
			settle( fig, 'spread' );
			return fig;

		}
	},
	{
		id: 'wheel-dish',
		title: 'The dish of a rear wheel',
		text: 'A rear hub has to make room for the sprockets, so its right flange stands much closer to the middle than its left one while the rim must still run midway between the ends of the axle, and since the two sets of spokes have to pull the rim sideways equally hard, the steep spokes on the right must be far tighter than the leaning ones on the left, which <span class="naz-c1">lose</span> most of their tension as the slider widens the cluster and leave the wheel weaker against a push from that side.',
		controls: [ 'slider' ],
		build( container, roomEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 1.22, 0 ] } ), wheel = buildWheel( P, { individual: true, stations: 96 } ), paint = tensionPainter( P ), centre = new Vector3( 0, 0, 0 );
			const tension = new Float64Array( 32 ), LIMIT = 1200, teeth = [ 11, 13, 15, 17, 19, 21, 24, 28 ];
			const body = part( freehubGeometry(), DARK ), spacer = part( once( 'spacer', () => parts.revolve( [[ 4.5, 0 ], [ 7, 0 ], [ 7, 1 ], [ 4.5, 1 ], [ 4.5, 0 ]], 32 ).rotateX( Math.PI / 2 ) ), STEEL );
			const cogs = teeth.map( ( n ) => part( sprocketGeometry( n ), STEEL ) );
			wheel.turning.add( body, ...cogs );
			wheel.still.add( spacer );
			s.root.add( wheel.root );
			let half = 50, left = 35, right = 35;
			const settle = ( f ) => {

				const t = f.params.room;
				half = 50 + 15 * t;
				left = 35 + 2 * t;
				right = 35 - 16 * t;
				wheel.setFlanges( left, right );
				wheel.axle.scale.z = 2 * half + 11;
				wheel.axle.position.z = 0;
				spacer.position.z = - half;
				spacer.scale.z = Math.max( 1e-3, half - left - LOCKNUT );
				body.position.z = half - 36 * t;
				body.scale.z = Math.max( 1e-3, 36 * t );
				body.visible = spacer.visible = t > 0.004;
				cogs.forEach( ( cog, k ) => {

					const z = half - 3.5 - k * 4.3, grown = smoothstep( 0, 2.5, z - 1.5 - body.position.z );
					cog.position.z = z;
					cog.scale.set( Math.max( 1e-3, grown ), Math.max( 1e-3, grown ), 1 );
					cog.visible = grown > 0;

				} );
				balancedTensions( wheel.spokes, LIMIT, tension );
				for ( let j = 0; j < 32; j ++ ) paint( wheel, j, tension[ j ] - LIMIT, 800 );

			};

			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A rear wheel seen almost from the front, its right flange moved towards the middle to make room for the sprockets',
				params: { room: 0.8 },
				onParam: settle,
				draw( f, ctx ) {

					const size = labelSize( 16 ), ink = withAlpha( P.ink, 0.55 );
					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 360, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					for ( const sp of wheel.spokes ) if ( sp.side < 0 ) {

						place( _pane, wheel.turning, s.camera, sp.hub[ 0 ], sp.hub[ 1 ], sp.hub[ 2 ], _a );
						place( _pane, wheel.turning, s.camera, sp.rim[ 0 ], sp.rim[ 1 ], sp.rim[ 2 ], _b );
						ctx.globalAlpha = 0.3 * clamp( ( LIMIT - tension[ sp.j ] ) / 800, 0, 1 );
						line( ctx, _a.x, _a.y, _b.x, _b.y, P.c1, 6 * Math.min( 1, f.width / 600 ) );

					}

					ctx.globalAlpha = 1;
					// the rim runs midway between the two ends of the axle
					const y = - 78;
					place( _pane, s.root, s.camera, 0, y, - half, _a );
					place( _pane, s.root, s.camera, 0, y, half, _b );
					place( _pane, s.root, s.camera, 0, y, 0, _c );
					line( ctx, _a.x, _a.y, _b.x, _b.y, ink, 1.2 );
					for ( const p of [ _a, _b, _c ] ) line( ctx, p.x, p.y - 7, p.x, p.y + 7, ink, 1.2 );
					label( ctx, `${ half.toFixed( 0 ) } mm to each end of the axle`, _c.x, Math.max( _a.y, _b.y ) + size * 1.2, { color: P.text, size: labelSize( 14 ) } );

					const lean = ( j ) => ( Math.asin( Math.abs( wheel.spokes[ j ].dir[ 2 ] ) ) * 180 / Math.PI ).toFixed( 1 );
					label( ctx, `left spokes ${ newtons( tension[ 0 ] ) }`, size, size * 1.2, { color: shade( P.c1, 0.92 ), size: labelSize( 18 ), align: 'left' } );
					label( ctx, `leaning ${ lean( 0 ) }°`, size, size * 1.2 + labelSize( 18 ) * 1.3, { color: P.text, size, align: 'left' } );
					label( ctx, `right spokes ${ newtons( tension[ 1 ] ) }`, f.width - size, size * 1.2, { color: P.text, size: labelSize( 18 ), align: 'right' } );
					label( ctx, `leaning ${ lean( 1 ) }°`, f.width - size, size * 1.2 + labelSize( 18 ) * 1.3, { color: P.text, size, align: 'right' } );

				}
			} );
			fig.slider( roomEl, 'room', { label: 'Room for the sprockets', format: ( t ) => `${ Math.round( t * 36 ) } millimetres`, color: P.c1 } );
			settle( fig );
			return fig;

		}
	}
];
