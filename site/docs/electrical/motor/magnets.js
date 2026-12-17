// Magnets and currents: the field of one of the motor's arc magnets, the two of them in their steel can with the armature's
// iron between them, the rings of field round a single wire and the field those rings add up to once the wire is wound into
// a coil on one tooth of the armature.
import { BufferGeometry, Float32BufferAttribute, InstancedInterleavedBuffer, InterleavedBufferAttribute, Vector3 } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { Figure, Projection, Section, circle, getStage, labelSize, palette, parts, reading, sculpt, smoothstep, vectorArrow, write } from 'naz.js/explain';
import { Currents, MU0, traceFieldLine } from 'naz.js/explain/sim';
import { stage, part, STEEL } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;

/**
 * The motor's sizes in millimetres, with the motor's axis along Z, its round sides (where the magnets sit) facing ±X and its
 * flats facing ±Y. The outside of the can and the windings are the maker's; the inside is measured from photographs of an
 * opened motor of the same size, and the rest is assumed where the comments say so.
 */
export const MOTOR = {
	// the can: Ø20.1 cut by flats 15.1 apart, 19.9 long, its front corner rounded 1.1, the front boss Ø6.15 standing 1.7 proud;
	// the wall thickness is not published and is assumed 0.5, and the can is placed with its front face at z = -10
	can: { radius: 10.05, flat: 7.55, wall: 0.5, length: 19.9, corner: 1.1, boss: 3.075, bossHeight: 1.7, front: - 10 },
	// the laminated core: about Ø12 and 12 long, three teeth about 3 wide, 17 to 19 sheets; the hub, the shoes and the slot
	// openings are assumed from the photographs, and the shaft is Ø2
	core: { radius: 6.0, hub: 2.5, neck: 1.5, shoe: 4.9, tip: 5.35, slot: 1.2, stack: 12, sheets: 19, shaft: 1.0 },
	// two C-shaped ferrite magnets on the round sides; the arc is measured at 100 to 130 degrees, the air gap of 0.4 to the core
	// is assumed, so is a length equal to the core's, and each magnet's ends are trimmed where they meet the flats of the can
	magnet: { inner: 6.4, arc: 110, length: 12 },
	// the shaft runs 38.0 from tip to tip and stands 9.4 in front of the can
	shaft: { length: 38.0, front: 9.4 },
	// enamelled copper wire of the -18100 winding, 0.18 bare; 100 turns on each tooth
	wire: { copper: 0.09, enamel: 0.1, turns: 100 },
	// the field under the magnets that the motor's speed constant implies, T
	gap: 0.14
};

/**
 * How strongly the magnets are magnetised, as the remanence of a magnet with a recoil permeability of one, in tesla. It is
 * chosen so that the cross-section of the motor worked out below gives the 0.14 T in the air gap that the maker's speed
 * constant implies. Sintered ferrite has 0.2 to 0.24 T; the lower figure stands for what the flat model leaves out, chiefly
 * the thin can approaching saturation and the field lost round the ends of the magnets.
 */
export const STRENGTH = 0.1465;

export const FERRITE = '#5C5F64', LAMINATION = '#C3C7CC', SHAFT = '#A7ABB0', ENAMEL = '#A4562A', COPPER = '#D38B4F';

// --- the motor's parts ------------------------------------------------------------------------------------------------------

/**
 * A point of the can's outline at an angle about the axis: a circle cut by two flats.
 *
 * @param {number} radius
 * @param {number} flat - Distance of each flat from the axis.
 * @param {number} angle - Radians from +X.
 * @return {number} Distance from the axis.
 */
function canRadius( radius, flat, angle ) {

	const s = Math.abs( Math.sin( angle ) );
	return s * radius > flat ? flat / s : radius;

}

/**
 * The drawn steel can: a tube with two flats, closed at the front by a face with a rounded rim and the bearing boss, open at
 * the back where the end cap goes. It is one closed solid, so a section can cut it open.
 *
 * @param {number} [around=160] - Points round the outline.
 * @return {BufferGeometry}
 */
export function canGeometry( around = 160 ) {

	const { radius: R, flat: F, wall: t, length, corner: c, boss, bossHeight, front } = MOTOR.can, back = front + length, bore = MOTOR.core.shaft + 0.02;
	const ring = ( r, f, z, toCircle = 0, circleRadius = 0 ) => {

		const out = [];
		for ( let i = 0; i < around; i ++ ) {

			const a = - i / around * TAU, d = canRadius( r, f, a ) * ( 1 - toCircle ) + circleRadius * toCircle;
			out.push( [ d * Math.cos( a ), d * Math.sin( a ), z ] );

		}

		return out;

	};

	const rings = [ ring( R, F, back ), ring( R, F, front + c ) ];
	for ( let k = 1; k <= 6; k ++ ) {

		const a = k / 6 * Math.PI / 2, d = c * ( 1 - Math.cos( a ) );
		rings.push( ring( R - d, F - d, front + c - c * Math.sin( a ) ) );

	}

	// across the front face to the boss, up the boss and in to the bearing bore
	for ( let k = 1; k <= 4; k ++ ) rings.push( ring( R - c, F - c, front, k / 4, boss ) );
	rings.push( ring( 0, 0, front - bossHeight + 0.2, 1, boss ), ring( 0, 0, front - bossHeight, 1, boss - 0.2 ), ring( 0, 0, front - bossHeight, 1, bore ) );
	rings.push( ring( 0, 0, front + t, 1, bore ) );
	// out along the inside of the front face and back along the inner wall
	const ri = R - t, fi = F - t, ci = Math.max( 0.2, c - t );
	for ( let k = 3; k >= 1; k -- ) rings.push( ring( ri - ci, fi - ci, front + t, k / 4, bore + 0.4 ) );
	for ( let k = 0; k <= 4; k ++ ) {

		const a = k / 4 * Math.PI / 2, d = ci * ( 1 - Math.sin( a ) );
		rings.push( ring( ri - d, fi - d, front + t + ci - ci * Math.cos( a ) ) );

	}

	rings.push( ring( ri, fi, back ) );
	return sculpt.loft( rings, { loop: true, crease: 35 } );

}

/**
 * The outline of one magnet in the cross-section, counter-clockwise: an arc of the given angle between the air gap and the
 * can, with radial ends, trimmed where it would run into the flats.
 *
 * @param {number} side - 1 for the magnet on +X, -1 for the one on -X.
 * @return {Array<Array<number>>} Points [ x, y ].
 */
export function magnetOutline( side ) {

	const { inner } = MOTOR.magnet, half = MOTOR.magnet.arc / 2 * DEG, outer = MOTOR.can.radius - MOTOR.can.wall, flat = MOTOR.can.flat - MOTOR.can.wall;
	const trim = flat / Math.sin( half ), corner = Math.asin( flat / outer ), pts = [];
	pts.push( [ inner * Math.cos( - half ), inner * Math.sin( - half ) ], [ trim * Math.cos( - half ), - flat ] );
	for ( let i = 0; i <= 40; i ++ ) {

		const a = - corner + 2 * corner * i / 40;
		pts.push( [ outer * Math.cos( a ), outer * Math.sin( a ) ] );

	}

	pts.push( [ trim * Math.cos( half ), flat ] );
	for ( let i = 0; i <= 40; i ++ ) {

		const a = half - 2 * half * i / 40;
		pts.push( [ inner * Math.cos( a ), inner * Math.sin( a ) ] );

	}

	return side > 0 ? pts : pts.map( ( [ x, y ] ) => [ - x, y ] ).reverse();

}

/**
 * Whether a point of the cross-section lies inside a magnet, and which.
 *
 * @param {number} x
 * @param {number} y
 * @return {number} 1 or -1 for the magnet on that side, 0 for neither.
 */
export function inMagnet( x, y ) {

	const r = Math.hypot( x, y );
	if ( r < MOTOR.magnet.inner || r > MOTOR.can.radius - MOTOR.can.wall || Math.abs( y ) > MOTOR.can.flat - MOTOR.can.wall ) return 0;
	return Math.abs( x ) >= r * Math.cos( MOTOR.magnet.arc / 2 * DEG ) ? Math.sign( x ) : 0;

}

/**
 * One of the two ferrite magnets, with its edges broken a little.
 *
 * @param {number} side - 1 or -1.
 * @return {BufferGeometry}
 */
export function magnetGeometry( side ) {

	return parts.extrude( parts.polygon( magnetOutline( side ) ), MOTOR.magnet.length, { chamfer: 0.15 } );

}

/**
 * The outline of one lamination of the armature, counter-clockwise: a hub round the shaft and three T-shaped teeth, the first
 * pointing along +X.
 *
 * @param {number} [turn=0] - Radians the core is turned about the axis.
 * @return {Array<Array<number>>}
 */
export function laminationOutline( turn = 0 ) {

	const { radius, hub, neck, shoe, tip, slot } = MOTOR.core, tipHalf = Math.PI / 3 - slot / radius / 2, root = Math.atan2( neck, Math.sqrt( hub * hub - neck * neck ) );
	const pts = [];
	for ( let k = 0; k < 3; k ++ ) {

		const a = turn + k * TAU / 3, c = Math.cos( a ), s = Math.sin( a ), put = ( u, v ) => pts.push( [ u * c - v * s, u * s + v * c ] );
		put( Math.sqrt( hub * hub - neck * neck ), - neck );
		put( shoe, - neck );
		put( tip * Math.cos( tipHalf ), - tip * Math.sin( tipHalf ) );
		for ( let i = 0; i <= 30; i ++ ) {

			const t = - tipHalf + 2 * tipHalf * i / 30;
			put( radius * Math.cos( t ), radius * Math.sin( t ) );

		}

		put( tip * Math.cos( tipHalf ), tip * Math.sin( tipHalf ) );
		put( shoe, neck );
		put( Math.sqrt( hub * hub - neck * neck ), neck );
		for ( let i = 1; i < 8; i ++ ) {

			const t = root + ( TAU / 3 - 2 * root ) * i / 8;
			put( hub * Math.cos( t ), hub * Math.sin( t ) );

		}

	}

	return pts;

}

/** Whether a point lies inside a closed outline, by the crossings of a ray. */
function insideOutline( pts, x, y ) {

	let inside = false;
	for ( let i = 0, j = pts.length - 1; i < pts.length; j = i ++ ) {

		const xi = pts[ i ][ 0 ], yi = pts[ i ][ 1 ], xj = pts[ j ][ 0 ], yj = pts[ j ][ 1 ];
		if ( ( yi > y ) !== ( yj > y ) && x < ( xj - xi ) * ( y - yi ) / ( yj - yi ) + xi ) inside = ! inside;

	}

	return inside;

}

/**
 * The armature's core: a stack of thin laminations pressed on the shaft, centred on z = 0, with a hair of space between
 * sheets so that the stack reads as the laminated part it is.
 *
 * @param {number} [turn=0]
 * @return {BufferGeometry}
 */
export function coreGeometry( turn = 0 ) {

	const { stack, sheets, shaft } = MOTOR.core, pitch = stack / sheets, outline = parts.polygon( laminationOutline( turn ) );
	outline.holes.push( parts.circlePath( 0, 0, shaft ) );
	const one = parts.extrude( outline, pitch - 0.05, { curveSegments: 24 } ), pieces = [];
	for ( let k = 0; k < sheets; k ++ ) pieces.push( one.clone().translate( 0, 0, - stack / 2 + pitch * ( k + 0.5 ) ) );
	one.dispose();
	return parts.assemble( pieces );

}

/**
 * The shaft along Z, its ends slightly rounded; by default the motor's whole shaft, from the tip in front of the can to the
 * stub behind the end cap.
 *
 * @param {number} [z0] - Front tip.
 * @param {number} [z1] - Rear tip.
 * @return {BufferGeometry}
 */
export function shaftGeometry( z0 = MOTOR.can.front - MOTOR.shaft.front, z1 = z0 + MOTOR.shaft.length ) {

	const r = MOTOR.core.shaft;
	return parts.revolve( [[ 0, z0 ], [ r - 0.15, z0 ], [ r, z0 + 0.15 ], [ r, z1 - 0.15 ], [ r - 0.15, z1 ], [ 0, z1 ]], 28 ).rotateX( Math.PI / 2 );

}

/**
 * A piece of enamelled wire along Y from `y0` to `y1`, its ends stripped of enamel for `bare` millimetres.
 *
 * @param {number} y0
 * @param {number} y1
 * @param {number} [bare=1.2]
 * @return {{enamel: BufferGeometry, copper: BufferGeometry}}
 */
export function wireGeometry( y0, y1, bare = 1.2 ) {

	const { copper: c, enamel: e } = MOTOR.wire;
	return {
		enamel: parts.revolve( [[ 0, y0 + bare ], [ e, y0 + bare ], [ e, y1 - bare ], [ 0, y1 - bare ]], 24 ),
		copper: parts.revolve( [[ 0, y0 ], [ c * 0.8, y0 ], [ c, y0 + 0.03 ], [ c, y1 - 0.03 ], [ c * 0.8, y1 ], [ 0, y1 ]], 24 )
	};

}

/**
 * One closed turn of wire round a rounded rectangle, as a tube.
 *
 * @param {Array<number>} centre - The middle of the turn.
 * @param {Array<number>} normal - Unit vector square to the turn.
 * @param {Array<number>} across - Unit vector in its plane along its first half width.
 * @param {number} a - Half width along `across`.
 * @param {number} b - Half width along the third direction.
 * @param {number} r - Corner radius.
 * @param {number} wire - Radius of the wire.
 * @param {number} [around=6]
 * @return {BufferGeometry}
 */
export function turnGeometry( centre, normal, across, a, b, r, wire, around = 6 ) {

	// a hundred of these make a coil, so the tube is laid down directly, its normals pointing out from the wire's middle
	const third = sculpt.cross( normal, across ), k = 5, count = 4 * ( k + 1 ), ring = new Float32Array( count * around * 6 );
	const corners = [[ a - r, b - r ], [ - a + r, b - r ], [ - a + r, - b + r ], [ a - r, - b + r ]];
	let o = 0;
	for ( let q = 0; q < 4; q ++ ) for ( let i = 0; i <= k; i ++ ) {

		const ang = ( q + i / k ) * Math.PI / 2, ou = Math.cos( ang ), ov = Math.sin( ang ), pu = corners[ q ][ 0 ] + r * ou, pv = corners[ q ][ 1 ] + r * ov;
		for ( let j = 0; j < around; j ++ ) {

			// the tube's section lies in the plane of the normal and the direction out from the corner
			const w = j / around * TAU, cw = Math.cos( w ), sw = Math.sin( w );
			for ( let c = 0; c < 3; c ++ ) {

				const n = ( across[ c ] * ou + third[ c ] * ov ) * cw + normal[ c ] * sw;
				ring[ o + c ] = centre[ c ] + across[ c ] * pu + third[ c ] * pv + n * wire;
				ring[ o + 3 + c ] = n;

			}

			o += 6;

		}

	}

	const position = new Float32Array( count * around * 18 ), normals = new Float32Array( count * around * 18 );
	let t = 0;
	const put = ( i, j ) => {

		const v = ( ( i % count ) * around + j % around ) * 6;
		for ( let c = 0; c < 3; c ++ ) {

			position[ t + c ] = ring[ v + c ];
			normals[ t + c ] = ring[ v + 3 + c ];

		}

		t += 3;

	};

	for ( let i = 0; i < count; i ++ ) for ( let j = 0; j < around; j ++ ) {

		put( i, j );
		put( i, j + 1 );
		put( i + 1, j );
		put( i, j + 1 );
		put( i + 1, j + 1 );
		put( i + 1, j );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( position, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( normals, 3 ) );
	g.userData.creased = true;
	return g;

}

// --- field lines --------------------------------------------------------------------------------------------------------------

/**
 * Field lines drawn as fine lines of constant width in the scene, each end of every piece with its own opacity, so that a line
 * fades where the field it follows grows weak. Fill it with `clear`, `add` or `piece`, then `commit`.
 */
export class FieldLines extends LineSegments2 {

	/**
	 * @param {number} capacity - The most pieces.
	 * @param {Object} [o]
	 * @param {string} [o.color]
	 * @param {number} [o.width=1.3] - CSS px.
	 */
	constructor( capacity, { color = palette().c3, width = 1.3 } = {} ) {

		const g = new LineSegmentsGeometry();
		g.setPositions( new Float32Array( capacity * 6 ) );
		const fade = new InstancedInterleavedBuffer( new Float32Array( capacity * 2 ), 2, 1 );
		g.setAttribute( 'instanceFadeStart', new InterleavedBufferAttribute( fade, 1, 0 ) );
		g.setAttribute( 'instanceFadeEnd', new InterleavedBufferAttribute( fade, 1, 1 ) );
		g.instanceCount = 0;
		const m = new LineMaterial( { color, linewidth: width * getStage().pixelRatio, worldUnits: false, transparent: true, depthWrite: false } );
		m.onBeforeCompile = ( shader ) => {

			shader.vertexShader = shader.vertexShader
				.replace( 'void main() {', 'attribute float instanceFadeStart;\nattribute float instanceFadeEnd;\nvarying float vFade;\nvoid main() {\n\tvFade = ( position.y < 0.5 ) ? instanceFadeStart : instanceFadeEnd;' );
			shader.fragmentShader = shader.fragmentShader
				.replace( 'void main() {', 'varying float vFade;\nvoid main() {' )
				.replace( 'gl_FragColor = vec4( diffuseColor.rgb, alpha );', 'gl_FragColor = vec4( diffuseColor.rgb, alpha * vFade );' );

		};

		m.customProgramCacheKey = () => 'naz-field-lines';
		super( g, m );
		this.frustumCulled = false;
		this.renderOrder = 3;
		this.capacity = capacity;
		this.count = 0;
		this._p = g.attributes.instanceStart.data;
		this._f = fade;

	}

	/** Empties the lines. */
	clear() {

		this.count = 0;

	}

	/**
	 * Adds one straight piece.
	 *
	 * @param {number} ax
	 * @param {number} ay
	 * @param {number} az
	 * @param {number} bx
	 * @param {number} by
	 * @param {number} bz
	 * @param {number} fa - Opacity at a, 0 to 1.
	 * @param {number} fb
	 */
	piece( ax, ay, az, bx, by, bz, fa, fb ) {

		if ( this.count >= this.capacity ) return;
		const p = this._p.array, f = this._f.array, o = this.count * 6;
		p[ o ] = ax;
		p[ o + 1 ] = ay;
		p[ o + 2 ] = az;
		p[ o + 3 ] = bx;
		p[ o + 4 ] = by;
		p[ o + 5 ] = bz;
		f[ this.count * 2 ] = fa;
		f[ this.count * 2 + 1 ] = fb;
		this.count ++;

	}

	/**
	 * Adds a polyline.
	 *
	 * @param {ArrayLike<number>} points - x, y, z in turn.
	 * @param {number} n - Points.
	 * @param {ArrayLike<number>} fades - One opacity for each point.
	 * @param {number} [scale=1] - Multiplies the coordinates, such as metres to millimetres.
	 */
	add( points, n, fades, scale = 1 ) {

		for ( let i = 0; i < n - 1; i ++ ) {

			const a = i * 3, b = a + 3;
			this.piece( points[ a ] * scale, points[ a + 1 ] * scale, points[ a + 2 ] * scale, points[ b ] * scale, points[ b + 1 ] * scale, points[ b + 2 ] * scale, fades[ i ], fades[ i + 1 ] );

		}

	}

	/** Sends the lines to the screen. */
	commit() {

		this._p.needsUpdate = true;
		this._f.needsUpdate = true;
		this.geometry.instanceCount = this.count;

	}

	/**
	 * Fades all the lines in or out together.
	 *
	 * @param {number} v - 0 to 1.
	 */
	fadeTo( v ) {

		this.material.opacity = v;

	}

}

/**
 * How visible a field line is where the field has a strength: nothing below `floor`, fully above `full`, and in between by the
 * logarithm, so that it fades over the orders of magnitude a field falls through.
 *
 * @param {number} b - T.
 * @param {number} floor
 * @param {number} full
 * @return {number}
 */
export function strength( b, floor, full ) {

	if ( ! ( b > floor ) ) return 0;
	return smoothstep( 0, 1, Math.log( b / floor ) / Math.log( full / floor ) );

}

const _v = new Vector3();

/**
 * Like the computer chapters' `keeper`, the room a model needs to keep one size at every angle, but counting only what is
 * left of it in front of a section that removes everything beyond `zMax`.
 *
 * @param {Object3D} object - Measured as it is now, before it is turned.
 * @param {Vector3} centre
 * @param {number} [zMax=0]
 * @return {Function} `half( f, rest, other, t )`, as `keeper` gives.
 */
export function cutKeeper( object, centre, zMax = 0 ) {

	let radius = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position || o.isInstancedMesh ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) {

			_v.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld );
			if ( _v.z <= zMax ) radius = Math.max( radius, _v.distanceTo( centre ) );

		}

	} );
	const half = ( f, rest = 0, other = half, t = 0 ) => Math.max( rest, ( radius + ( other.radius - radius ) * t ) * 1.03 / Math.min( 1, f.width / f.height ) );
	half.radius = radius;
	return half;

}

// --- the magnets as currents ----------------------------------------------------------------------------------------------

/**
 * Adds one of the arc magnets to a set of currents. A magnet magnetised evenly along its radius has the field of the currents
 * that flow round its surface: along its two ends, parallel to the axis, and round its arcs at its front and back. Cut into
 * thin shells, each shell is a loop of four straight and curved wires carrying the magnetisation times the shell's thickness.
 * Lengths are in metres.
 *
 * @param {Currents} currents
 * @param {number} side - 1 for the magnet on +X, whose north pole faces the axis; -1 for the other, whose south pole does.
 * @param {number} remanence - T.
 * @param {Object} [o]
 * @param {number} [o.shells=10]
 * @param {number} [o.chords=8] - Straight pieces in each arc.
 * @param {number} [o.length] - Of the magnet, m.
 */
export function addArcMagnet( currents, side, remanence, { shells = 10, chords = 8, length = MOTOR.magnet.length * 1e-3 } = {} ) {

	const inner = MOTOR.magnet.inner * 1e-3, outer = ( MOTOR.can.radius - MOTOR.can.wall ) * 1e-3, flat = ( MOTOR.can.flat - MOTOR.can.wall ) * 1e-3, half = MOTOR.magnet.arc / 2 * DEG;
	const dr = ( outer - inner ) / shells, z = length / 2, a = new Float64Array( 3 ), b = new Float64Array( 3 ), middle = side > 0 ? 0 : Math.PI;
	// the magnet on +X is magnetised inwards and the other outwards, and the current that stands for this runs up the end
	// at -side times the end angle, round the front, down the other end and back round the rear
	const I = remanence / MU0 * dr;
	for ( let s = 0; s < shells; s ++ ) {

		// a shell that reaches past the trim meets the flats, so its ends lie on the flat there instead of on the radial face
		const r = inner + ( s + 0.5 ) * dr, end = Math.min( half, Math.asin( Math.min( 1, flat / r ) ) ), from = - side * end, to = side * end;
		const at = ( angle, zz, out ) => {

			out[ 0 ] = r * Math.cos( middle + angle );
			out[ 1 ] = r * Math.sin( middle + angle );
			out[ 2 ] = zz;
			return out;

		};

		currents.segment( at( from, - z, a ), at( from, z, b ), I );
		for ( let k = 0; k < chords; k ++ ) currents.segment( at( from + ( to - from ) * k / chords, z, a ), at( from + ( to - from ) * ( k + 1 ) / chords, z, b ), I );
		currents.segment( at( to, z, a ), at( to, - z, b ), I );
		for ( let k = 0; k < chords; k ++ ) currents.segment( at( to + ( from - to ) * k / chords, - z, a ), at( to + ( from - to ) * ( k + 1 ) / chords, - z, b ), I );

	}

}

// --- the cross-section solved -----------------------------------------------------------------------------------------------

/** Positions from 0 out to `outer`: evenly `step` apart up to `fine`, then each gap `grow` times the last. */
function gradedAxis( fine, step, outer, grow ) {

	const out = [];
	const n = Math.round( fine / step );
	for ( let i = 0; i <= n; i ++ ) out.push( i * step );
	let x = n * step, d = step;
	while ( x < outer ) {

		d *= grow;
		x += d;
		out.push( x );

	}

	return out;

}

/**
 * The magnetic field in the cross-section of a long machine, where iron gathers the field and magnets drive it, worked out on a
 * grid that is fine in the middle and coarser further out. The unknown is the flux function A, whose contours are the field
 * lines and whose difference between two points is the flux that passes between them per unit length; Ampère's law round
 * every node of the grid gives one equation, and the whole set is solved by conjugate gradients, a few steps at a time so
 * that a figure stays smooth while it works. Every material is linear. The section is assumed to be mirrored about y = 0,
 * where A is zero, so only the upper half is stored. Lengths are in millimetres and fields in tesla.
 */
export class CrossSection {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.step=0.125] - Grid spacing in the middle.
	 * @param {number} [o.fine=11] - Half width of the evenly spaced middle.
	 * @param {number} [o.outer=30] - Where the field is taken as zero.
	 * @param {number} [o.grow=1.12]
	 */
	constructor( { step = 0.125, fine = 11, outer = 30, grow = 1.12 } = {} ) {

		const half = gradedAxis( fine, step, outer, grow );
		this.xs = Float64Array.from( [ ...half.slice( 1 ).map( ( v ) => - v ).reverse(), ...half ] );
		this.ys = Float64Array.from( half );
		const nx = this.nx = this.xs.length, ny = this.ny = this.ys.length, N = nx * ny, E = ( nx - 1 ) * ( ny - 1 );
		this.nu = new Float64Array( E );
		this.brx = new Float64Array( E );
		this.bry = new Float64Array( E );
		this.A = new Float64Array( N );
		this._d = new Float64Array( N );
		this._e = new Float64Array( N );
		this._n = new Float64Array( N );
		this._s = new Float64Array( N );
		this._l = new Float64Array( N );
		this._r = new Float64Array( N );
		this._z = new Float64Array( N );
		this._p = new Float64Array( N );
		this._q = new Float64Array( N );
		this._rz = 0;
		this._r0 = 0;
		this.iterations = 0;
		this.done = false;
		this._started = false;

	}

	/**
	 * Fills every cell of the grid from a description of the section.
	 *
	 * @param {function(number, number, Float64Array):void} material - Receives the middle of a cell and writes into the array
	 *     its relative reluctivity (one over the relative permeability) and the x and y components of its remanence, T.
	 */
	setMaterials( material ) {

		const { xs, ys, nx, ny } = this, out = new Float64Array( 3 );
		for ( let j = 0; j < ny - 1; j ++ ) for ( let i = 0; i < nx - 1; i ++ ) {

			const e = j * ( nx - 1 ) + i;
			out[ 0 ] = 1;
			out[ 1 ] = out[ 2 ] = 0;
			material( ( xs[ i ] + xs[ i + 1 ] ) / 2, ( ys[ j ] + ys[ j + 1 ] ) / 2, out );
			this.nu[ e ] = out[ 0 ];
			this.brx[ e ] = out[ 1 ];
			this.bry[ e ] = out[ 2 ];

		}

		this.done = this._started = false;

	}

	/** Builds the equations and an incomplete factorisation of them that the conjugate gradients are preconditioned with. */
	_start() {

		const { xs, ys, nx, ny, nu, brx, bry } = this, E = nx - 1, D = this._d, aE = this._e, aN = this._n, S = this._s, L = this._l;
		for ( let j = 1; j < ny - 1; j ++ ) for ( let i = 1; i < nx - 1; i ++ ) {

			const k = j * nx + i, dxe = xs[ i + 1 ] - xs[ i ], dxw = xs[ i ] - xs[ i - 1 ], dyn = ys[ j + 1 ] - ys[ j ], dys = ys[ j ] - ys[ j - 1 ];
			const ne = j * E + i, nw = ne - 1, se = ne - E, sw = se - 1;
			// each face of the node's cell crosses two cells of the grid, each with its own material
			const e = ( nu[ se ] * dys + nu[ ne ] * dyn ) / ( 2 * dxe ), w = ( nu[ sw ] * dys + nu[ nw ] * dyn ) / ( 2 * dxw );
			const n = ( nu[ nw ] * dxw + nu[ ne ] * dxe ) / ( 2 * dyn ), s = ( nu[ sw ] * dxw + nu[ se ] * dxe ) / ( 2 * dys );
			D[ k ] = e + w + n + s;
			aE[ k ] = i < nx - 2 ? e : 0; // a neighbour on the outer edge holds A = 0 and drops out
			aN[ k ] = j < ny - 2 ? n : 0;
			// a magnet drives the field like a current sheet wherever its magnetisation changes
			S[ k ] = ( nu[ se ] * bry[ se ] * dys + nu[ ne ] * bry[ ne ] * dyn - nu[ sw ] * bry[ sw ] * dys - nu[ nw ] * bry[ nw ] * dyn
				- nu[ nw ] * brx[ nw ] * dxw - nu[ ne ] * brx[ ne ] * dxe + nu[ sw ] * brx[ sw ] * dxw + nu[ se ] * brx[ se ] * dxe ) / 2;

		}

		for ( let j = 1; j < ny - 1; j ++ ) for ( let i = 1; i < nx - 1; i ++ ) {

			const k = j * nx + i;
			let d = D[ k ];
			if ( i > 1 ) d -= aE[ k - 1 ] * aE[ k - 1 ] / L[ k - 1 ];
			if ( j > 1 ) d -= aN[ k - nx ] * aN[ k - nx ] / L[ k - nx ];
			L[ k ] = d;

		}

		this.A.fill( 0 );
		this._r.set( S );
		this._precondition( this._r, this._z );
		this._p.set( this._z );
		this._rz = this._dot( this._r, this._z );
		this._r0 = Math.sqrt( this._dot( S, S ) );
		this.iterations = 0;
		this._started = true;

	}

	_dot( a, b ) {

		let s = 0;
		for ( let k = 0; k < a.length; k ++ ) s += a[ k ] * b[ k ];
		return s;

	}

	_multiply( x, y ) {

		const { nx, ny } = this, D = this._d, aE = this._e, aN = this._n;
		for ( let j = 1; j < ny - 1; j ++ ) for ( let i = 1, k = j * nx + 1; i < nx - 1; i ++, k ++ ) {

			y[ k ] = D[ k ] * x[ k ] - aE[ k ] * x[ k + 1 ] - aE[ k - 1 ] * x[ k - 1 ] - aN[ k ] * x[ k + nx ] - aN[ k - nx ] * x[ k - nx ];

		}

	}

	_precondition( x, y ) {

		const { nx, ny } = this, aE = this._e, aN = this._n, L = this._l;
		for ( let j = 1; j < ny - 1; j ++ ) for ( let i = 1, k = j * nx + 1; i < nx - 1; i ++, k ++ ) y[ k ] = ( x[ k ] + aE[ k - 1 ] * y[ k - 1 ] + aN[ k - nx ] * y[ k - nx ] ) / L[ k ];
		for ( let j = ny - 2; j >= 1; j -- ) for ( let i = nx - 2, k = j * nx + nx - 2; i >= 1; i --, k -- ) y[ k ] += ( aE[ k ] * y[ k + 1 ] + aN[ k ] * y[ k + nx ] ) / L[ k ];

	}

	/**
	 * Carries the solution on for about `ms` milliseconds.
	 *
	 * @param {number} [ms=6]
	 * @param {number} [tolerance=1e-7] - Of the residual, relative to the start.
	 * @return {boolean} Whether it has converged.
	 */
	solve( ms = 6, tolerance = 1e-7 ) {

		if ( this.done ) return true;
		if ( ! this._started ) this._start();
		const t0 = performance.now(), A = this.A, r = this._r, z = this._z, p = this._p, q = this._q, N = A.length;
		do {

			this._multiply( p, q );
			const alpha = this._rz / this._dot( p, q );
			let rr = 0;
			for ( let k = 0; k < N; k ++ ) {

				A[ k ] += alpha * p[ k ];
				r[ k ] -= alpha * q[ k ];
				rr += r[ k ] * r[ k ];

			}

			this.iterations ++;
			if ( Math.sqrt( rr ) <= tolerance * this._r0 || this.iterations > 3000 ) {

				this.done = true;
				break;

			}

			this._precondition( r, z );
			const rz = this._dot( r, z ), beta = rz / this._rz;
			this._rz = rz;
			for ( let k = 0; k < N; k ++ ) p[ k ] = z[ k ] + beta * p[ k ];

		} while ( performance.now() - t0 < ms );

		return this.done;

	}

	/**
	 * The cell of the grid a point falls in.
	 *
	 * @param {Float64Array} axis
	 * @param {number} v
	 * @return {number}
	 */
	static cell( axis, v ) {

		let lo = 0, hi = axis.length - 2;
		if ( v <= axis[ 0 ] ) return 0;
		if ( v >= axis[ hi + 1 ] ) return hi;
		while ( lo < hi ) {

			const m = ( lo + hi + 1 ) >> 1;
			if ( axis[ m ] <= v ) lo = m;
			else hi = m - 1;

		}

		return lo;

	}

	/**
	 * The field at a point of the section from a flux function on this grid, taken as even across y = 0.
	 *
	 * @param {Float64Array} A - This grid's `A`, or a mixture of two of them.
	 * @param {number} x
	 * @param {number} y
	 * @param {Float64Array} out - Receives Bx and By.
	 * @return {Float64Array} out
	 */
	field( A, x, y, out ) {

		const { xs, ys, nx } = this, i = CrossSection.cell( xs, x ), j = CrossSection.cell( ys, Math.abs( y ) ), k = j * nx + i;
		const dx = xs[ i + 1 ] - xs[ i ], dy = ys[ j + 1 ] - ys[ j ];
		out[ 0 ] = ( A[ k + nx ] - A[ k ] + A[ k + nx + 1 ] - A[ k + 1 ] ) / ( 2 * dy );
		out[ 1 ] = - ( A[ k + 1 ] - A[ k ] + A[ k + nx + 1 ] - A[ k + nx ] ) / ( 2 * dx ) * ( y < 0 ? - 1 : 1 );
		return out;

	}

	/**
	 * Draws the field lines of a flux function as its contours, `step` of flux apart, into a set of lines, with each piece
	 * as visible as the field is strong there. The lower half is the mirror of the upper.
	 *
	 * @param {Float64Array} A
	 * @param {number} step - Flux between neighbouring lines, T mm.
	 * @param {FieldLines} lines
	 * @param {number} z - Height of the plane the lines are drawn in.
	 * @param {function(number):number} fade - Opacity for a field strength.
	 * @param {function(number, number):number} [mask] - Opacity for a point, such as where a part is no longer there.
	 */
	contour( A, step, lines, z, fade, mask = null ) {

		const { xs, ys, nx, ny } = this, px = _px, py = _py;
		lines.clear();
		for ( let j = 0; j < ny - 1; j ++ ) for ( let i = 0; i < nx - 1; i ++ ) {

			const k = j * nx + i, a0 = A[ k ], a1 = A[ k + 1 ], a2 = A[ k + nx + 1 ], a3 = A[ k + nx ];
			const lo = Math.min( a0, a1, a2, a3 ), hi = Math.max( a0, a1, a2, a3 );
			const k0 = Math.ceil( lo / step - 0.5 ), k1 = Math.floor( hi / step - 0.5 );
			if ( k1 < k0 ) continue;
			const x0 = xs[ i ], x1 = xs[ i + 1 ], y0 = ys[ j ], y1 = ys[ j + 1 ];
			const bx = ( a3 - a0 + a2 - a1 ) / ( 2 * ( y1 - y0 ) ), by = ( a1 - a0 + a2 - a3 ) / ( 2 * ( x1 - x0 ) );
			let f = fade( Math.hypot( bx, by ) );
			if ( mask !== null ) f *= mask( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2 );
			if ( f <= 0.004 ) continue;
			for ( let l = k0; l <= k1; l ++ ) {

				const v = ( l + 0.5 ) * step;
				let n = 0;
				// where the level crosses each side of the cell, going round it
				if ( ( a0 - v ) * ( a1 - v ) < 0 ) {

					px[ n ] = x0 + ( x1 - x0 ) * ( v - a0 ) / ( a1 - a0 );
					py[ n ++ ] = y0;

				}

				if ( ( a1 - v ) * ( a2 - v ) < 0 ) {

					px[ n ] = x1;
					py[ n ++ ] = y0 + ( y1 - y0 ) * ( v - a1 ) / ( a2 - a1 );

				}

				if ( ( a2 - v ) * ( a3 - v ) < 0 ) {

					px[ n ] = x1 + ( x0 - x1 ) * ( v - a2 ) / ( a3 - a2 );
					py[ n ++ ] = y1;

				}

				if ( ( a3 - v ) * ( a0 - v ) < 0 ) {

					px[ n ] = x0;
					py[ n ++ ] = y1 + ( y0 - y1 ) * ( v - a3 ) / ( a0 - a3 );

				}

				if ( n === 2 ) {

					lines.piece( px[ 0 ], py[ 0 ], z, px[ 1 ], py[ 1 ], z, f, f );
					lines.piece( px[ 0 ], - py[ 0 ], z, px[ 1 ], - py[ 1 ], z, f, f );

				} else if ( n === 4 ) {

					// a saddle: pair the crossings the way the middle of the cell lies
					const centre = ( a0 + a1 + a2 + a3 ) / 4 > v === a0 > v, p = centre ? 1 : 3;
					lines.piece( px[ 0 ], py[ 0 ], z, px[ p ], py[ p ], z, f, f );
					lines.piece( px[ 2 ], py[ 2 ], z, px[ 4 - p ], py[ 4 - p ], z, f, f );
					lines.piece( px[ 0 ], - py[ 0 ], z, px[ p ], - py[ p ], z, f, f );
					lines.piece( px[ 2 ], - py[ 2 ], z, px[ 4 - p ], - py[ 4 - p ], z, f, f );

				}

			}

		}

		lines.commit();

	}

}

const _px = new Float64Array( 4 ), _py = new Float64Array( 4 );

/** The corners of a turn in the order its current takes them, as multiples of its half sizes across and along the axis. */
const CORNERS = [[ 1, - 1 ], [ 1, 1 ], [ - 1, 1 ], [ - 1, - 1 ]];

/**
 * The materials of the motor's cross-section through the middle of its magnets: the steel can if it is there, the two magnets,
 * the laminated core and the shaft. Steel is taken as having a relative permeability of 1000 and ferrite 1.05.
 *
 * @param {boolean} can
 * @param {number} remanence - T.
 * @return {function(number, number, Float64Array):void} For `CrossSection.setMaterials`.
 */
export function motorSection( can, remanence ) {

	const lamination = laminationOutline(), { radius: R, flat: F, wall: t } = MOTOR.can;
	return ( x, y, out ) => {

		const r = Math.hypot( x, y ), m = inMagnet( x, y );
		if ( can && r <= R && Math.abs( y ) <= F && ! ( r < R - t && Math.abs( y ) < F - t ) ) out[ 0 ] = 1e-3;
		else if ( m !== 0 ) {

			// the magnet on +X has its north pole facing in, the one on -X its south pole: both drive the field towards -X
			out[ 0 ] = 1 / 1.05;
			out[ 1 ] = - remanence * x / r * m;
			out[ 2 ] = - remanence * y / r * m;

		} else if ( r <= MOTOR.core.radius + 0.01 && ( r <= MOTOR.core.shaft || insideOutline( lamination, x, y ) ) ) out[ 0 ] = 1e-3;

	};

}

/**
 * The mean field across the air gap under the magnet on +X, along a circle in the middle of the gap, T.
 *
 * @param {CrossSection} section
 * @param {Float64Array} A
 * @return {number}
 */
export function gapField( section, A ) {

	const r = ( MOTOR.core.radius + MOTOR.magnet.inner ) / 2, half = MOTOR.magnet.arc / 2 * DEG;
	let sum = 0;
	for ( let k = 0; k <= 60; k ++ ) {

		const a = - half + 2 * half * k / 60;
		section.field( A, r * Math.cos( a ), r * Math.sin( a ), _b2 );
		sum -= _b2[ 0 ] * Math.cos( a ) + _b2[ 1 ] * Math.sin( a );

	}

	return sum / 61;

}

const _b2 = new Float64Array( 2 );

// --- drawing help ---------------------------------------------------------------------------------------------------------

/**
 * Writes a line of text at the top left of a figure, in the given row counted from the top.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} row
 * @param {string} text
 * @param {string} color
 * @param {number} [alpha=1]
 */
function note( ctx, row, text, color, alpha = 1 ) {

	const size = labelSize( 15 );
	write( ctx, text, 12, 18 + row * size * 1.45, color, size, 'left', alpha );

}

/** A small arrowhead on a line drawn in the overlay, pointing from ( x0, y0 ) to ( x1, y1 ). */
function chevron( ctx, x0, y0, x1, y1, color, size, alpha ) {

	const l = Math.hypot( x1 - x0, y1 - y0 );
	if ( l < 1e-6 || alpha <= 0.01 ) return;
	const ux = ( x1 - x0 ) / l, uy = ( y1 - y0 ) / l, before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.beginPath();
	ctx.moveTo( x1 + ux * size, y1 + uy * size );
	ctx.lineTo( x1 - ux * size * 0.6 - uy * size * 0.75, y1 - uy * size * 0.6 + ux * size * 0.75 );
	ctx.lineTo( x1 - ux * size * 0.6 + uy * size * 0.75, y1 - uy * size * 0.6 - ux * size * 0.75 );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.globalAlpha = before;

}

/** Millitesla or tesla, whichever reads better. */
function teslas( b ) {

	const a = Math.abs( b );
	if ( a >= 0.0995 ) return `${ a.toFixed( 2 ) } T`;
	if ( a >= 0.00995 ) return `${ ( a * 1e3 ).toFixed( 0 ) } mT`;
	if ( a >= 0.000995 ) return `${ ( a * 1e3 ).toFixed( 1 ) } mT`;
	return `${ ( a * 1e3 ).toFixed( 2 ) } mT`;

}

export { teslas, note, chevron };

// --- figures ------------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'mag-arc',
		title: 'One arc magnet',
		text: 'Each of the motor\'s two magnets, shown here cut through its middle, is a curved piece of ferrite magnetised through its thickness, with its <span class="naz-c5">north pole</span> on the inside of the curve and its south pole on the outside, and its <span class="naz-c3">field lines</span>, worked out here from the currents that flow round the surface of such a magnet, leave the north face, curl round the ends and come back into the south face, growing faint as they spread into the air.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.26, - 0.4, 0 ] } ), centre = new Vector3( 4.5, 0, - 2 );
			const magnet = part( magnetGeometry( 1 ), FERRITE );
			s.root.add( magnet );
			const keep = cutKeeper( s.root, centre );
			const section = new Section( s.root );
			section.add( magnet, { angle: 45, spacing: 0.6 } );
			const lines = new FieldLines( 24000, { color: P.c3 } );
			lines.position.z = 0.04;
			s.root.add( lines );

			// the field is worked out a line at a time once the figure is first seen, so that the page loads without waiting
			const field = new Currents( 520 ), point = new Float64Array( 3 ), buffer = new Float32Array( 3 * 900 ), fades = new Float32Array( 900 );
			addArcMagnet( field, 1, STRENGTH, { shells: 26, chords: 8 } );
			// a line ends once it has come back through the magnet and out of its north face, so it is drawn round only once; a
			// line that runs out of the figure first is traced back from its seed too, through the magnet and out of its south face
			const loop = { inside: false, out: false, back: false };
			const source = {
					vector: ( x, y, z, out ) => field.field( x, y, z, out ),
					near: ( x, y ) => {

						const m = inMagnet( x * 1e3, y * 1e3 ) !== 0;
						if ( m ) {

							if ( loop.out ) return 0;
							loop.inside = true;

						} else if ( loop.inside ) {

							if ( ! loop.back && Math.hypot( x, y ) < inner ) return 0;
							loop.out = loop.back;

						}

						return - 1;

					}
				}, queue = [];
			const inner = MOTOR.magnet.inner * 1e-3, half = ( MOTOR.magnet.arc / 2 - 9 ) * DEG, bounds = [ - 0.02, - 0.02, - 0.02, 0.02, 0.02, 0.02 ];
			const run = ( x, y, z, back ) => {

				const o = { step: 1e-4, maxStep: 6e-4, tolerance: 4e-7, sink: 1e-9, close: 0, bounds, direction: back ? - 1 : 1 };
				loop.inside = loop.out = false;
				loop.back = back;
				const n = traceFieldLine( source, x, y, z, buffer, o );
				for ( let i = 0; i < n; i ++ ) {

					field.field( buffer[ i * 3 ], buffer[ i * 3 + 1 ], buffer[ i * 3 + 2 ], point );
					// and fades before it reaches the edge of the figure, however the magnet is turned
					const d = Math.hypot( buffer[ i * 3 ] * 1e3 - centre.x, buffer[ i * 3 + 1 ] * 1e3 - centre.y, buffer[ i * 3 + 2 ] * 1e3 - centre.z );
					fades[ i ] = strength( Math.hypot( point[ 0 ], point[ 1 ], point[ 2 ] ), 2e-3, 0.03 ) * ( 1 - smoothstep( 9.5, 12.5, d ) );

				}

				lines.add( buffer, n, fades, 1e3 );
				return o.stopped;

			};

			const trace = ( x, y, z ) => () => {

				if ( run( x, y, z, false ) === 'bounds' ) run( x, y, z, true );
				lines.commit();

			};

			// seeds just off the north face, spread across it in the plane of the cut
			for ( let i = 0; i < 11; i ++ ) {

				const a = - half + 2 * half * i / 10;
				queue.push( trace( ( inner - 3e-5 ) * Math.cos( a ), ( inner - 3e-5 ) * Math.sin( a ), 0 ) );

			}

			field.field( inner - 1e-4, 0, 0, point );
			const faceText = `field at the north face  ${ teslas( Math.abs( point[ 0 ] ) ) }`, view = new Projection();
			let shown = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.35 ),
				control: s.control,
				simulated: true,
				settled: () => queue.length === 0 && shown >= 1,
				label: 'A curved ferrite magnet cut through its middle, with its field lines leaving the inside of the curve and coming back to the outside',
				update( f, dt ) {

					const t0 = performance.now();
					while ( queue.length > 0 && performance.now() - t0 < 8 ) queue.shift()();
					if ( queue.length === 0 ) shown = Math.min( 1, shown + dt * 2.5 );
					lines.fadeTo( queue.length === 0 ? smoothstep( 0, 1, shown ) : 0 );

				},
				draw( f, ctx ) {

					s.frame( f, keep( f, 13 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					const size = labelSize( 17 ), r = MOTOR.magnet.inner, o = MOTOR.can.radius - MOTOR.can.wall;
					write( ctx, 'N', view.x( r + 0.75, 0, 0 ), view.y( r + 0.75, 0, 0 ), P.c5, size );
					write( ctx, 'S', view.x( o - 0.75, 0, 0 ), view.y( o - 0.75, 0, 0 ), P.text, size );
					note( ctx, 0, faceText, P.text, shown );

				}
			} );
			return fig;

		}
	},
	{
		id: 'mag-can',
		title: 'Two magnets in the can',
		text: 'In the motor the two magnets face each other with opposite poles across the iron core of the armature and the steel <span class="naz-c4">can</span> closes the loop, so the <span class="naz-c3">field lines</span>, worked out here for a slice through the middle with the magnets made just strong enough to give the 0.14 tesla in the air gap that the motor\'s speed implies, cross the gap into the core, leave through the other magnet and crowd back round the thin can at close to the most that steel can carry, and when you slide the can away they have to find their way back through the air and the field in the gap falls to little more than a third.',
		controls: [ 'slider' ],
		build( container, canEl ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.42, 0 ] } ), centre = new Vector3( 0, 0, - 5 ), away = new Vector3( 0, 0, - 10 ), middle = new Vector3(), travel = 16.6;
			const can = part( canGeometry(), STEEL ), core = part( coreGeometry(), LAMINATION ), shaft = part( shaftGeometry(), SHAFT );
			const magnets = [ part( magnetGeometry( 1 ), FERRITE ), part( magnetGeometry( - 1 ), FERRITE ) ];
			s.root.add( can, core, shaft, ...magnets );
			const keepIn = cutKeeper( s.root, centre );
			can.position.z = - travel;
			const keepOut = cutKeeper( s.root, away );
			keepOut.radius = Math.max( keepOut.radius, Math.hypot( 16.3, away.z ) ); // room for the lines that spread out once the can has gone
			can.position.z = 0;
			const section = new Section( s.root );
			section.add( can, { angle: 45, spacing: 0.7 } ).add( core, { angle: - 45, spacing: 0.5 } ).add( shaft, { angle: 45, spacing: 0.4 } );
			for ( const m of magnets ) section.add( m, { angle: 45, spacing: 0.6 } );
			const lines = new FieldLines( 40000, { color: P.c3, width: 1.2 } );
			lines.position.z = 0.04;
			s.root.add( lines );

			// the section through the middle of the magnets, with the can and without it, solved a little at a time
			const withCan = new CrossSection(), without = new CrossSection();
			withCan.setMaterials( motorSection( true, STRENGTH ) );
			without.setMaterials( motorSection( false, STRENGTH ) );
			const mixed = new Float64Array( withCan.A.length ), b = new Float64Array( 2 ), view = new Projection();
			const { radius: R, flat: F, wall: t } = MOTOR.can, fade = ( v ) => strength( v, 0.008, 0.08 );
			// lines in the wall of the can fade as the can leaves the plane they are drawn in
			const wall = ( x, y ) => {

				const r = Math.hypot( x, y ), inWall = r < R + 0.1 && Math.abs( y ) < F + 0.1 && ! ( r < R - t - 0.06 && Math.abs( y ) < F - t - 0.06 );
				return ( inWall ? 0.6 * state.inPlane : 1 ) * ( 1 - smoothstep( 13, 16, r ) );

			};

			const state = { ready: false, shown: 0, drawn: - 1, inPlane: 1, gap: 0, steel: 0 };
			const gapReading = reading( 'field in the gap  {0} T', 2 ), steelReading = reading( 'in the steel of the can  {0} T', 1 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				simulated: true,
				settled: () => state.ready && state.shown >= 1,
				label: 'The two magnets, the armature core and the steel can cut through the middle, with the field lines of the magnets, and the can sliding away',
				params: { can: 1 },
				update( f, dt ) {

					if ( ! state.ready ) {

						if ( withCan.solve( 7 ) && without.solve( 7 ) ) {

							state.ready = true;
							state.drawn = - 1;
							f.invalidate();

						}

					} else state.shown = Math.min( 1, state.shown + dt * 2 );

				},
				draw( f, ctx ) {

					// the can slides back off the magnets; the field is that of the can when it covers them and of the bare
					// magnets when it has gone, and in between a mixture of the two weighted by how much of them it still covers
					const out = 1 - f.params.can, slide = smoothstep( 0, 1, out ) * travel, back = MOTOR.can.front + MOTOR.can.length - slide;
					const covered = Math.max( 0, Math.min( 1, ( back + MOTOR.magnet.length / 2 ) / MOTOR.magnet.length ) );
					can.position.z = - slide;
					state.inPlane = smoothstep( - 0.6, 0.6, back );
					if ( state.ready && state.drawn !== covered + state.inPlane ) {

						state.drawn = covered + state.inPlane;
						for ( let k = 0; k < mixed.length; k ++ ) mixed[ k ] = covered * withCan.A[ k ] + ( 1 - covered ) * without.A[ k ];
						withCan.contour( mixed, 0.1, lines, 0, fade, wall );
						state.gap = gapField( withCan, mixed );
						withCan.field( mixed, 0, F - t / 2, b );
						state.steel = Math.hypot( b[ 0 ], b[ 1 ] );

					}

					lines.fadeTo( smoothstep( 0, 1, state.shown ) );
					// the view draws back with the can, so that it stays in the frame
					middle.lerpVectors( centre, away, smoothstep( 0, 1, out ) );
					s.frame( f, keepIn( f, 12, keepOut, smoothstep( 0, 1, out ) ), middle );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					const size = labelSize( 17 ), r = MOTOR.magnet.inner + 1.3;
					write( ctx, 'N', view.x( r, 0, 0 ), view.y( r, 0, 0 ), P.c5, size );
					write( ctx, 'S', view.x( - r, 0, 0 ), view.y( - r, 0, 0 ), P.muted, size );
					if ( ! state.ready ) {

						note( ctx, 0, 'working out the field', P.muted );
						return;

					}

					note( ctx, 0, gapReading( state.gap ), P.c3, state.shown );
					note( ctx, 1, 'the maker\'s figures imply about 0.14 T', P.muted, state.shown );
					note( ctx, 2, steelReading( state.steel ), P.c4, state.shown * state.inPlane );
					ctx.save();
					ctx.globalAlpha *= state.inPlane * state.shown;
					circle( ctx, view.x( 0, MOTOR.can.flat - MOTOR.can.wall / 2, 0 ), view.y( 0, MOTOR.can.flat - MOTOR.can.wall / 2, 0 ), 2.6, P.c4 );
					ctx.restore();

				}
			} );
			fig.slider( canEl, 'can', { label: 'How far the can is slid away', value: 1, map: ( t ) => 1 - t, unmap: ( v ) => 1 - v, color: P.c4, format: ( t ) => `${ Math.round( t * 100 ) } percent of the way off` } );
			return fig;

		}
	},
	{
		id: 'mag-wire',
		title: 'The field of a current',
		text: 'A current in a straight wire, here a length of the motor\'s own enamelled copper wire 0.18 millimetres thick, makes a field that runs in <span class="naz-c3">rings</span> round it, as strong as the <span class="naz-c1">current</span> is and fading with the distance from the wire, so that the 2.1 amperes the motor draws when it is held still give only 0.42 millitesla a millimetre away.',
		controls: [ 'slider' ],
		build( container, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.42, - 0.5, 0 ] } ), centre = new Vector3( 0, 0, 0 ), top = 8.5;
			const w = wireGeometry( - top, top );
			s.root.add( part( w.enamel, ENAMEL, { threshold: 60 } ), part( w.copper, COPPER, { threshold: 60 } ) );
			const keep = keeper( s.root, centre );
			const lines = new FieldLines( 6000, { color: P.c3, width: 1.3 } );
			s.root.add( lines );

			// the rings are traced once through the field of the wire; only their strength changes with the current
			const field = new Currents( 2 ), buffer = new Float32Array( 3 * 400 ), heights = [ - 5, 0, 5 ], radii = [ 0.45, 0.7, 1.0, 1.45, 2.1, 3.0, 4.2, 5.8 ];
			field.segment( [ 0, - top * 1e-3, 0 ], [ 0, top * 1e-3, 0 ], 1 );
			const rings = [];
			for ( const h of heights ) for ( const r of radii ) {

				const n = traceFieldLine( field, r * 1e-3, h * 1e-3, 0, buffer, { step: r * 6e-5, maxStep: r * 7e-5, tolerance: r * 1e-8, sink: 0 } );
				rings.push( { r, h, n, points: Float32Array.from( buffer.subarray( 0, n * 3 ) ), fades: new Float32Array( n ) } );

			}

			const view = new Projection(), probe = new Float64Array( 3 ), state = { drawn: - 1 };
			const currentReading = reading( 'current  {0} A', 2 ), probeReading = reading( '1 mm out  {0} mT', 3 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'A straight enamelled copper wire with rings of magnetic field round it',
				params: { current: 1.4 },
				draw( f, ctx ) {

					const I = f.params.current;
					if ( state.drawn !== I ) {

						state.drawn = I;
						field.current[ 0 ] = I;
						lines.clear();
						for ( const ring of rings ) {

							const b = MU0 * I / ( TAU * ring.r * 1e-3 );
							ring.fades.fill( strength( b, 1.5e-5, 4e-4 ) );
							lines.add( ring.points, ring.n, ring.fades, 1e3 );

						}

						lines.commit();

					}

					s.frame( f, keep( f, 9.5 ), centre );
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );

					// the direction of the field on each ring, and of the current along the wire
					for ( const ring of rings ) {

						if ( ring.r < 1 ) continue;
						const p = ring.points, i = Math.floor( ring.n * 0.37 ) * 3, alpha = ring.fades[ 0 ];
						const x0 = view.x( p[ i ] * 1e3, p[ i + 1 ] * 1e3, p[ i + 2 ] * 1e3 ), y0 = view.y( p[ i ] * 1e3, p[ i + 1 ] * 1e3, p[ i + 2 ] * 1e3 );
						const x1 = view.x( p[ i + 3 ] * 1e3, p[ i + 4 ] * 1e3, p[ i + 5 ] * 1e3 ), y1 = view.y( p[ i + 3 ] * 1e3, p[ i + 4 ] * 1e3, p[ i + 5 ] * 1e3 );
						chevron( ctx, x0, y0, x1, y1, P.c3, 4 + 2 * Math.min( 1, ring.r / 3 ), alpha );

					}

					const ax = view.x( 0, 1.5, 0 ), ay = view.y( 0, 1.5, 0 ), bx = view.x( 0, 3.8, 0 ), by = view.y( 0, 3.8, 0 );
					vectorArrow( ctx, ax, ay, bx, by, P.c1, 3.2, P.paper, smoothstep( 0, 0.1, I ) );

					// the field one millimetre from the wire, worked out from the wire's current
					field.field( 1e-3, 0, 0, probe );
					const B = Math.hypot( probe[ 0 ], probe[ 1 ], probe[ 2 ] ), px = view.x( 1, 0, 0 ), py = view.y( 1, 0, 0 );
					circle( ctx, px, py, 3.2, P.ink );
					const size = labelSize( 15 ), right = view.x( 4, 0, 0 ) > px;
					write( ctx, probeReading( B * 1e3 ), px + ( right ? 1 : - 1 ) * 10, py + size * 1.1, P.c3, size, right ? 'left' : 'right' );
					note( ctx, 0, currentReading( I ), P.c1 );

				}
			} );
			fig.slider( currentEl, 'current', { label: 'Current in the wire', map: ( t ) => t * 2.1, unmap: ( v ) => v / 2.1, color: P.c1, format: ( t ) => `${ ( t * 2.1 ).toFixed( 2 ) } amperes` } );
			return fig;

		}
	},
	{
		id: 'mag-coil',
		title: 'A coil on a tooth',
		text: 'Wind the same wire <span class="naz-c4">a hundred times</span> round one tooth of the armature, as the motor does, and the rings of all the turns add up between them into a <span class="naz-c3">field</span> that runs through the tooth, as strong as the number of turns times the <span class="naz-c1">current</span>, the ampere-turns, so that at the 1.4 amperes one coil carries when the motor is held still the turns together make 140 ampere-turns, shown here as the field of the wire alone before the iron of the tooth gathers it.',
		controls: [ 'slider', 'slider' ],
		build( container, turnsEl, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.45, 0 ] } ), tooth = Math.PI / 2, centre = new Vector3( 0, 2.5, - 4 );
			const core = part( coreGeometry( tooth ), LAMINATION ), shaft = part( shaftGeometry( - 9.5, 9.5 ), SHAFT );

			// the winding: layer on layer of turns round the neck of the tooth, each layer as long as the slot allows
			const turns = coilTurns( tooth ), wire = MOTOR.wire.enamel;
			const pieces = turns.map( ( t ) => turnGeometry( t.centre, t.normal, t.across, t.a, t.b, t.round, wire * 0.98 ) );
			const perTurn = pieces[ 0 ].attributes.position.count;
			const coil = part( parts.assemble( pieces ), ENAMEL, { threshold: 89, width: 0.8 } );
			s.root.add( core, shaft, coil );
			const keep = cutKeeper( s.root, centre );
			const section = new Section( s.root );
			section.add( core, { angle: - 45, spacing: 0.5 } ).add( shaft, { angle: 45, spacing: 0.4 } ).add( coil, { angle: 45, spacing: 0.15, outline: false } );
			const lines = new FieldLines( 30000, { color: P.c3, width: 1.25 } );
			lines.position.z = 0.04;
			s.root.add( lines );

			const field = new Currents( 120 ), buffer = new Float32Array( 3 * 1400 ), back = new Float32Array( 3 * 1400 ), fades = new Float32Array( 1400 );
			const point = new Float64Array( 3 ), seeds = new Float64Array( 24 ), flux = new Float64Array( 201 ), view = new Projection(), state = { drawn: '', b: 0, mid: 0, bText: '', midText: '' };
			const source = { vector: ( x, y, z, out ) => field.field( x, y, z, out ) }, bounds = [ - 0.016, - 0.016, - 0.016, 0.016, 0.016, 0.016 ];
			const ampereTurns = reading( '{0} turns × {1} A = {2} ampere-turns', 0, 2, 0 ), oneTurn = reading( '1 turn × {0} A = {1} ampere-turns', 2, 1 );

			/** The currents of the first `n` turns, grouped a few to a loop, and the field lines through them. */
			function retrace( n, I ) {

				const scale = 0.024 * ( 0.2 + 0.8 * Math.min( 1, n * Math.abs( I ) / 140 ) );
				field.clear();
				const group = n <= 12 ? 1 : 6, a = new Float64Array( 3 ), b = new Float64Array( 3 ), t0 = turns[ 0 ];
				let sum = 0;
				for ( let k = 0; k < n; k += group ) {

					const m = Math.min( group, n - k ), t = turns[ k + Math.floor( ( m - 1 ) / 2 ) ];
					sum += t.s * m;
					// round the corners counter-clockwise seen from the tip of the tooth, so that the field points out along it
					for ( let c = 0; c < 4; c ++ ) {

						const [ u0, v0 ] = CORNERS[ c ], [ u1, v1 ] = CORNERS[ ( c + 1 ) % 4 ];
						for ( let q = 0; q < 3; q ++ ) {

							a[ q ] = ( t.centre[ q ] + t.across[ q ] * t.a * u0 + t.third[ q ] * t.b * v0 ) * 1e-3;
							b[ q ] = ( t.centre[ q ] + t.across[ q ] * t.a * u1 + t.third[ q ] * t.b * v1 ) * 1e-3;

						}

						field.segment( a, b, I * m );

					}

				}

				// seeds across the inside of the coil at its middle, as far apart as the flux between them
				const sMid = n > 0 ? sum / n : t0.s, half = MOTOR.core.neck - 0.05, samples = 200, count = 12, at = ( u, k ) => ( t0.normal[ k ] * sMid + t0.across[ k ] * u ) * 1e-3;
				let total = 0;
				for ( let i = 0; i <= samples; i ++ ) {

					const u = - half + 2 * half * i / samples;
					field.field( at( u, 0 ), at( u, 1 ), 0, point );
					if ( i > 0 ) total += Math.abs( point[ 0 ] * t0.normal[ 0 ] + point[ 1 ] * t0.normal[ 1 ] );
					flux[ i ] = total;

				}

				for ( let c = 0, i = 0; c < count; c ++ ) {

					const want = ( c + 0.5 ) / count * total;
					while ( i < samples - 1 && flux[ i + 1 ] < want ) i ++;
					const u = - half + 2 * half * ( i + Math.min( 1, ( want - flux[ i ] ) / Math.max( 1e-30, flux[ i + 1 ] - flux[ i ] ) ) ) / samples;
					seeds[ c * 2 ] = at( u, 0 );
					seeds[ c * 2 + 1 ] = at( u, 1 );

				}

				lines.clear();
				for ( let c = 0; c < count; c ++ ) {

					const o = { step: 5e-5, maxStep: 8e-4, tolerance: 6e-7, sink: 0, close: 1e-4, bounds, maxPoints: 1400 };
					let n1 = traceFieldLine( source, seeds[ c * 2 ], seeds[ c * 2 + 1 ], 0, buffer, o );
					if ( o.stopped !== 'closed' ) {

						// an open line is traced back from its seed too, and the two halves joined
						const n2 = traceFieldLine( source, seeds[ c * 2 ], seeds[ c * 2 + 1 ], 0, back, Object.assign( o, { direction: - 1, maxPoints: 1401 - n1 } ) );
						for ( let i = n1 - 1; i >= 0; i -- ) for ( let q = 0; q < 3; q ++ ) buffer[ ( i + n2 - 1 ) * 3 + q ] = buffer[ i * 3 + q ];
						for ( let i = 0; i < n2; i ++ ) for ( let q = 0; q < 3; q ++ ) buffer[ i * 3 + q ] = back[ ( n2 - 1 - i ) * 3 + q ];
						n1 = Math.min( 1400, n1 + n2 - 1 );

					}

					for ( let i = 0; i < n1; i ++ ) {

						field.field( buffer[ i * 3 ], buffer[ i * 3 + 1 ], buffer[ i * 3 + 2 ], point );
						const d = Math.hypot( buffer[ i * 3 ] * 1e3 - centre.x, buffer[ i * 3 + 1 ] * 1e3 - centre.y, buffer[ i * 3 + 2 ] * 1e3 - centre.z );
						fades[ i ] = strength( Math.hypot( point[ 0 ], point[ 1 ], point[ 2 ] ) / scale, 0.04, 0.4 ) * ( 1 - smoothstep( 8.5, 11.5, d ) );

					}

					lines.add( buffer, n1, fades, 1e3 );

				}

				lines.commit();
				field.field( t0.normal[ 0 ] * sMid * 1e-3, t0.normal[ 1 ] * sMid * 1e-3, 0, point );
				state.b = Math.hypot( point[ 0 ], point[ 1 ], point[ 2 ] );
				state.mid = sMid;
				state.bText = teslas( state.b );
				state.midText = `field in the middle of the coil  ${ state.bText }`;

			}

			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The armature core cut through its middle with a coil wound round one tooth and the field lines of the coil',
				params: { turns: 100, current: 1.4 },
				draw( f, ctx ) {

					const n = f.params.turns, I = f.params.current, key = n + ' ' + I;
					coil.geometry.setDrawRange( 0, perTurn * n );
					if ( state.drawn !== key ) {

						state.drawn = key;
						retrace( n, I );

					}

					s.frame( f, keep( f, 10 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					const px = view.x( 0, state.mid, 0 ), py = view.y( 0, state.mid, 0 ), size = labelSize( 15 );
					circle( ctx, px, py, 3.2, P.ink );
					write( ctx, state.bText, px + 9, py - size * 0.9, P.c3, size, 'left' );
					note( ctx, 0, n === 1 ? oneTurn( I, I ) : ampereTurns( n, I, n * I ), P.c1 );
					note( ctx, 1, state.midText, P.c3 );

				}
			} );
			fig.slider( turnsEl, 'turns', { label: 'Turns of wire on the tooth', map: ( t ) => Math.max( 1, Math.round( Math.pow( 100, t ) ) ), unmap: ( v ) => Math.log( v ) / Math.log( 100 ), color: P.c4, format: ( t ) => `${ Math.max( 1, Math.round( Math.pow( 100, t ) ) ) } turns` } );
			fig.slider( currentEl, 'current', { label: 'Current in the wire', map: ( t ) => t * 1.4, unmap: ( v ) => v / 1.4, color: P.c1, format: ( t ) => `${ ( t * 1.4 ).toFixed( 2 ) } amperes` } );
			return fig;

		}
	}
];

/**
 * The turns of one coil round a tooth, in the order they are wound: layer on layer outwards from the neck, each layer running
 * from the hub to the shoe of the tooth as far as the slot leaves room, until there are as many turns as the winding has.
 *
 * @param {number} angle - Direction the tooth points in, radians from +X.
 * @return {Array<Object>} Each turn's centre, the unit vectors along the tooth (`normal`), across it and along the axis
 *     (`third`), its half sizes `a` and `b`, its corner radius `round` and its distance `s` from the axis, in millimetres.
 */
export function coilTurns( angle ) {

	const { neck, shoe, tip, radius, hub, stack } = MOTOR.core, d = MOTOR.wire.enamel * 2, tipHalf = Math.PI / 3 - MOTOR.core.slot / radius / 2;
	const normal = [ Math.cos( angle ), Math.sin( angle ), 0 ], across = [ - Math.sin( angle ), Math.cos( angle ), 0 ], third = [ 0, 0, 1 ];
	// the underside of the shoe, from the neck out to the tip of the shoe, and the line half way to the next tooth
	const shoeU = tip * Math.sin( tipHalf ), shoeS = tip * Math.cos( tipHalf ), out = [];
	for ( let layer = 0; out.length < MOTOR.wire.turns; layer ++ ) {

		const u = neck + 0.08 + d * ( layer + 0.5 ), lift = u - neck;
		const sMax = shoe - ( u - neck ) / ( shoeU - neck ) * ( shoe - shoeS ) - d * 0.6;
		const sMin = Math.max( u < hub + 0.1 ? Math.sqrt( ( hub + 0.1 ) ** 2 - u * u ) : 0, u / Math.tan( Math.PI / 3 - 0.06 ) ) + d * 0.5;
		const count = Math.floor( ( sMax - sMin ) / d ) + 1;
		if ( count < 1 || layer > 20 ) break;
		for ( let k = 0; k < count && out.length < MOTOR.wire.turns; k ++ ) {

			const s = layer % 2 === 0 ? sMin + k * d : sMin + ( count - 1 - k ) * d;
			out.push( { s, centre: [ normal[ 0 ] * s, normal[ 1 ] * s, 0 ], normal, across, third, a: u, b: stack / 2 + lift, round: lift } );

		}

	}

	return out;

}
