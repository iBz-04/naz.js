// Motion into electricity: a magnet sliding past a loop of wire, then the hub's ring of twenty-six magnets unrolled over its
// row of claws and rolled up again round its one coil, and last the reasons the claw plates are slit, the core laminated,
// the air gap thin and the hub notchy when it is turned by hand.
import { BufferGeometry, CircleGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Vector3 } from 'naz.js';
import { Figure, Projection, Section, circle, label, labelSize, line, palette, parts, reading, sculpt, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Currents, traceFieldLine } from 'naz.js/explain/sim';
import { stage, part, STEEL } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { CrossSection, FieldLines, chevron, note, strength } from '../motor/magnets.js';
import { GENERATOR, SON28 } from './model.js';

const TAU = Math.PI * 2;

/**
 * The sizes of the SON 28's generator that these figures use, in millimetres, as radii from the axle and lengths along it, with
 * the axle along Z and the middle of the hub at z = 0. They are taken from the hub's own model, which says for each whether it
 * is printed by the maker, measured on the maker's half-section drawing (to about half a millimetre), derived or assumed: the
 * magnet ring, claw band, winding, core sleeve and pressure tube are measured; the 26 poles are reported; the equal magnet
 * blocks, the steel ring's share of the wall over the magnets, the claw plates' sheet thickness, the claws' widths, tip gap
 * and slit, and the bobbin's cheeks are assumed; the flux linkage and the voltage constant are derived from a laboratory test
 * of the earlier hub; the wheel is assumed to be the 702 mm test wheel.
 */
const S = SON28;
export const SON = {
	poles: S.magnets.poles,
	magnet: { inner: S.magnets.inner / 2, outer: S.magnets.outer / 2, length: S.magnets.length, gap: S.magnets.gap },
	ring: ( S.ring.outer - S.magnets.outer ) / 2,
	wall: S.wall,
	// the claws' widths at root and tip are in degrees of arc
	claw: { outer: S.claws.outer / 2, inner: S.claws.inner / 2, band: S.claws.band, root: S.claws.root, tip: S.claws.tip, gap: S.claws.gap, slit: S.claws.slit },
	plate: S.claws.sheet,
	coil: { inner: S.coil.inner / 2, outer: S.coil.outer / 2, length: S.coil.length, cheek: S.coil.cheek },
	core: { inner: S.core.inner / 2, outer: S.core.outer / 2 },
	axle: S.axle.diameter / 2,
	tube: { radius: S.tube.diameter / 2, at: S.tube.radius, turns: S.tube.turns },
	wheel: GENERATOR.circumference,
	linkage: GENERATOR.linkage,
	k: GENERATOR.k
};

/** The plates' inner and outer faces, and the radius at which the claws are bent up from them, as in the hub's model. */
const PLATE_IN = SON.claw.band / 2 + SON.plate, PLATE_OUT = PLATE_IN + SON.plate, BEND = SON.claw.outer - 2 * SON.plate;

/** The middle of the air gap, where the unrolled strip keeps its length, and one pole pitch measured there, in mm. */
const R0 = ( SON.claw.outer + SON.magnet.inner ) / 2, LENGTH = TAU * R0, PITCH = LENGTH / SON.poles;

export const COPPER = '#C47A45', CHEEK = '#3A3B3D', LAMINATION = '#B9BEC4', RING = '#C98A63', TUBE = '#E4E2DC', SOUTH = '#8C939C';

/**
 * Electrical cycles a second at a riding speed: 13 cycles for each turn of the wheel.
 *
 * @param {number} kmh
 * @return {number} Hz.
 */
export function frequency( kmh ) {

	return SON.poles / 2 * kmh / 3.6 / SON.wheel;

}

// --- solids that can be rolled up ---------------------------------------------------------------------------------------------

/**
 * A six-sided solid given as a map of the unit cube, each face cut into a grid so that the solid can later be bent.
 *
 * @param {function(number, number, number, Array<number>):void} at - Writes the point at ( u, v, w ) into the array.
 * @param {number} nu - Cuts along u.
 * @param {number} nv
 * @param {number} nw
 * @return {BufferGeometry}
 */
export function hexahedron( at, nu, nv, nw ) {

	const n = [ nu, nv, nw ], uvw = [ 0, 0, 0 ], centre = [ 0, 0, 0 ], q = [[ 0, 0, 0 ], [ 0, 0, 0 ], [ 0, 0, 0 ], [ 0, 0, 0 ]], pos = [];
	at( 0.5, 0.5, 0.5, centre );
	const corner = [[ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ]];
	for ( let k = 0; k < 3; k ++ ) for ( let side = 0; side < 2; side ++ ) {

		const a = ( k + 1 ) % 3, b = ( k + 2 ) % 3;
		for ( let i = 0; i < n[ a ]; i ++ ) for ( let j = 0; j < n[ b ]; j ++ ) {

			for ( let c = 0; c < 4; c ++ ) {

				uvw[ k ] = side;
				uvw[ a ] = ( i + corner[ c ][ 0 ] ) / n[ a ];
				uvw[ b ] = ( j + corner[ c ][ 1 ] ) / n[ b ];
				at( uvw[ 0 ], uvw[ 1 ], uvw[ 2 ], q[ c ] );

			}

			// wind the two triangles so that they face away from the middle of the solid
			const e1 = sculpt.sub( q[ 1 ], q[ 0 ] ), e2 = sculpt.sub( q[ 2 ], q[ 0 ] ), normal = sculpt.cross( e1, e2 );
			const out = sculpt.dot( normal, sculpt.sub( q[ 0 ], centre ) ) >= 0, order = out ? [ 0, 1, 2, 0, 2, 3 ] : [ 0, 2, 1, 0, 3, 2 ];
			for ( const o of order ) pos.push( q[ o ][ 0 ], q[ o ][ 1 ], q[ o ][ 2 ] );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return parts.finish( g, 30 );

}

/**
 * A straight slab in the unrolled frame, cut along X into `nx` pieces.
 *
 * @param {number} x0
 * @param {number} x1
 * @param {number} y0
 * @param {number} y1
 * @param {number} z0
 * @param {number} z1
 * @param {number} nx
 * @return {BufferGeometry}
 */
function slab( x0, x1, y0, y1, z0, z1, nx ) {

	return hexahedron( ( u, v, w, out ) => {

		out[ 0 ] = x0 + ( x1 - x0 ) * u;
		out[ 1 ] = y0 + ( y1 - y0 ) * w;
		out[ 2 ] = z0 + ( z1 - z0 ) * v;

	}, nx, 1, 1 );

}

/**
 * Where a point of the unrolled strip goes when the strip is bent to a curvature: X runs along the strip, Y out of it, and the
 * strip is curled downwards about a centre 1 / κ below it, so that at κ = 1 / R0 it closes into the ring of the hub with its
 * axis at y = −R0. The strip keeps its length at Y = 0.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} kappa - 1/mm.
 * @param {Float32Array|Float64Array} out
 * @param {number} o - Where in `out` to write X and Y.
 * @return {number} How far the point has turned, radians.
 */
export function rollPoint( x, y, kappa, out, o ) {

	if ( kappa < 1e-7 ) {

		out[ o ] = x;
		out[ o + 1 ] = y;
		return 0;

	}

	const a = x * kappa, R = 1 / kappa, r = R + y;
	out[ o ] = r * Math.sin( a );
	out[ o + 1 ] = r * Math.cos( a ) - R;
	return a;

}

/**
 * Keeps the flat shape of a part built in the unrolled frame and bends it, with its outline, to any curvature. A part made of
 * pieces one pole pitch apart can also be slid along the strip, each piece coming round again at the far end.
 */
export class Rollable {

	/**
	 * @param {Mesh} mesh - Made with `part` from a geometry in the unrolled frame.
	 * @param {number} [period=0] - The spacing of its pieces, if it is to slide.
	 */
	constructor( mesh, period = 0 ) {

		this.mesh = mesh;
		this.period = period;
		const g = mesh.geometry;
		this.position = g.attributes.position;
		this.normal = g.attributes.normal;
		this.p0 = Float32Array.from( this.position.array );
		this.n0 = Float32Array.from( this.normal.array );
		const edges = mesh.children.find( ( o ) => o.isLineSegments2 );
		this.edges = edges ? edges.geometry.attributes.instanceStart.data : null;
		this.e0 = this.edges ? Float32Array.from( this.edges.array ) : null;
		mesh.traverse( ( o ) => {

			o.frustumCulled = false;

		} );
		this.kappa = - 1;
		this.shift = 0;

	}

	/** How far a point at `x` moves along the strip when the part is slid by `shift`, its piece wrapping round. */
	_slide( x, shift ) {

		if ( this.period === 0 || shift === 0 ) return x;
		const k = Math.floor( ( x + LENGTH / 2 ) / this.period ), c = - LENGTH / 2 + ( k + 0.5 ) * this.period;
		const moved = ( ( ( c + shift + LENGTH / 2 ) % LENGTH ) + LENGTH ) % LENGTH - LENGTH / 2;
		return x - c + moved;

	}

	/**
	 * Bends the part.
	 *
	 * @param {number} kappa - Curvature, 1/mm; 0 is flat and 1 / R0 the closed ring.
	 * @param {number} [shift=0] - How far it is slid along the strip, mm.
	 */
	set( kappa, shift = 0 ) {

		if ( kappa === this.kappa && shift === this.shift ) return;
		this.kappa = kappa;
		this.shift = shift;
		const p = this.position.array, n = this.normal.array, p0 = this.p0, n0 = this.n0;
		for ( let i = 0; i < p.length; i += 3 ) {

			const a = rollPoint( this._slide( p0[ i ], shift ), p0[ i + 1 ], kappa, p, i ), c = Math.cos( a ), s = Math.sin( a );
			p[ i + 2 ] = p0[ i + 2 ];
			n[ i ] = n0[ i ] * c + n0[ i + 1 ] * s;
			n[ i + 1 ] = - n0[ i ] * s + n0[ i + 1 ] * c;
			n[ i + 2 ] = n0[ i + 2 ];

		}

		this.position.needsUpdate = true;
		this.normal.needsUpdate = true;
		if ( this.edges !== null ) {

			const e = this.edges.array, e0 = this.e0;
			for ( let i = 0; i < e.length; i += 3 ) {

				rollPoint( this._slide( e0[ i ], shift ), e0[ i + 1 ], kappa, e, i );
				e[ i + 2 ] = e0[ i + 2 ];

			}

			this.edges.needsUpdate = true;

		}

	}

}

/** Centre of the n-th pole along the unrolled strip, mm. */
const poleAt = ( i ) => - LENGTH / 2 + ( i + 0.5 ) * PITCH;

/**
 * One claw, in the unrolled frame: the foot where it is bent up from the rim of its plate and the tapered finger, wide at the
 * root and narrow at the tip, that runs along the coil towards the other plate, one sheet thick.
 *
 * @param {number} x - Its middle along the strip.
 * @param {number} side - −1 for a claw of the plate at −Z, 1 for one of the plate at +Z.
 * @return {Array<BufferGeometry>}
 */
function clawGeometry( x, side ) {

	const { outer, root, tip, gap } = SON.claw, deg = Math.PI / 180 * R0, zr = side * PLATE_OUT, zt = - side * ( PLATE_IN - gap );
	const foot = hexahedron( ( u, v, w, out ) => {

		out[ 0 ] = x + ( 2 * u - 1 ) * root * deg / 2;
		out[ 1 ] = BEND - R0 + ( outer - SON.plate - BEND ) * w;
		out[ 2 ] = side * ( PLATE_IN + SON.plate * v );

	}, 3, 1, 1 );
	const finger = hexahedron( ( u, v, w, out ) => {

		const half = ( root + ( tip - root ) * v ) * deg / 2;
		out[ 0 ] = x + ( 2 * u - 1 ) * half;
		out[ 1 ] = outer - SON.plate - R0 + SON.plate * w;
		out[ 2 ] = zr + ( zt - zr ) * v;

	}, 3, 8, 1 );
	return [ foot, finger ];

}

/**
 * The flat disc of a claw plate alone, in the unrolled frame, with its radial slit, which keeps one width at every radius.
 *
 * @param {number} side - −1 or 1.
 * @param {number} slit - mm.
 * @return {BufferGeometry}
 */
function discGeometry( side, slit ) {

	const r0 = SON.core.inner, z0 = side * PLATE_IN, z1 = side * PLATE_OUT;
	return hexahedron( ( u, v, w, out ) => {

		const r = r0 + ( BEND - r0 ) * w, half = slit / 2 * R0 / r;
		out[ 0 ] = - LENGTH / 2 + half + ( LENGTH - 2 * half ) * u;
		out[ 1 ] = r - R0;
		out[ 2 ] = z0 + ( z1 - z0 ) * v;

	}, 104, 1, 1 );

}

/**
 * The 13 claws of one plate, in the unrolled frame.
 *
 * @param {number} side - −1 or 1.
 * @return {Array<BufferGeometry>}
 */
function clawsGeometry( side ) {

	const out = [];
	for ( let i = side < 0 ? 0 : 1; i < SON.poles; i += 2 ) out.push( ...clawGeometry( poleAt( i ), side ) );
	return out;

}

/**
 * A ring about the axle (Z), as a solid of revolution: from radius r0 to r1 and from z0 to z1.
 *
 * @param {number} r0
 * @param {number} r1
 * @param {number} z0
 * @param {number} z1
 * @return {BufferGeometry}
 */
function annulus( r0, r1, z0, z1 ) {

	return parts.revolve( [[ r0, z0 ], [ r1, z0 ], [ r1, z1 ], [ r0, z1 ], [ r0, z0 ]], 104 ).rotateX( Math.PI / 2 );

}

/**
 * The parts of the generator that the strip figure rolls up: the claws of both plates, and the plates' discs drawn as a wash
 * so that the coil can be seen through them, the core sleeve, the coil on its bobbin with the pressure tube wound on it, the
 * north and south magnets and the steel ring they sit on.
 *
 * @param {Object} P - The palette.
 * @return {Object<string, Mesh>}
 */
function generatorParts( P ) {

	const { coil, core, magnet, tube } = SON, hz = coil.length / 2, w = hz - coil.cheek;
	const north = [], south = [];
	for ( let i = 0; i < SON.poles; i ++ ) {

		const x = poleAt( i ), half = PITCH / 2 - magnet.gap / 2;
		( i % 2 === 0 ? north : south ).push( slab( x - half, x + half, magnet.inner - R0, magnet.outer - R0, - magnet.length / 2, magnet.length / 2, 4 ) );

	}

	// the pressure tube runs once round the coil for each pitch of its helix, so on the strip it is seven slanting runs
	const runs = [], step = ( 2 * hz - 2 * coil.cheek - 2.6 ) / tube.turns;
	for ( let k = 0; k < tube.turns; k ++ ) {

		const pts = [];
		for ( let i = 0; i <= 104; i ++ ) pts.push( [ - LENGTH / 2 + LENGTH * i / 104, tube.at - R0, - w + 1.3 + step * ( k + i / 104 ) ] );
		runs.push( sculpt.sweep( pts, tube.radius, { around: 10 } ) );

	}

	return {
		left: part( parts.assemble( clawsGeometry( - 1 ), [], true ), P.c0 ),
		right: part( parts.assemble( clawsGeometry( 1 ), [], true ), P.c2 ),
		leftDisc: part( discGeometry( - 1, SON.claw.slit ), P.c0, { ghost: 0.32 } ),
		rightDisc: part( discGeometry( 1, SON.claw.slit ), P.c2, { ghost: 0.32 } ),
		core: part( slab( - LENGTH / 2, LENGTH / 2, core.inner - R0, core.outer - R0, - PLATE_IN, PLATE_IN, 104 ), LAMINATION ),
		coil: part( slab( - LENGTH / 2, LENGTH / 2, coil.inner - R0, coil.outer - R0, - w, w, 104 ), COPPER ),
		cheeks: part( parts.assemble( [ slab( - LENGTH / 2, LENGTH / 2, core.outer - R0, coil.outer + 0.6 - R0, - hz, - w, 104 ), slab( - LENGTH / 2, LENGTH / 2, core.outer - R0, coil.outer + 0.6 - R0, w, hz, 104 ) ] ), CHEEK ),
		tube: part( parts.assemble( runs ), TUBE ),
		north: part( parts.assemble( north ), P.c5 ),
		south: part( parts.assemble( south ), SOUTH ),
		ring: part( slab( - LENGTH / 2, LENGTH / 2, magnet.outer - R0, magnet.outer + SON.ring - R0, - magnet.length / 2, magnet.length / 2, 104 ), RING )
	};

}

/**
 * Like `keeper`, the room a model needs to keep one size at every angle, for a model that rolls up: it is measured at several
 * curvatures, each about its own centre, and the room and the centre are blended between them.
 *
 * @param {Object3D} object
 * @param {function(number):void} pose - Bends the model to a share of the way rolled up, 0 to 1.
 * @param {function(number, Vector3):Vector3} centreAt - The centre for a share of the way.
 * @param {number} [samples=9]
 * @return {function(Object, number, Vector3):number} `half( view, t, centre )` writes the centre and gives the height to frame.
 */
function rollKeeper( object, pose, centreAt, samples = 9 ) {

	const radii = [], c = new Vector3();
	for ( let i = 0; i < samples; i ++ ) {

		const t = i / ( samples - 1 );
		pose( t );
		radii.push( keeper( object, centreAt( t, c ) ).radius );

	}

	return ( view, t, centre ) => {

		const s = Math.min( samples - 1.0001, t * ( samples - 1 ) ), i = Math.floor( s ), r = radii[ i ] + ( radii[ i + 1 ] - radii[ i ] ) * ( s - i );
		centreAt( t, centre );
		return r * 1.03 / Math.min( 1, view.width / view.height );

	};

}

// --- drawing help -------------------------------------------------------------------------------------------------------------

/**
 * The newest part of a trace kept in a ring buffer, drawn into a box with the newest sample at its right edge.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} box - `x`, `y`, `w`, `h` and `mid`, the height of the zero line as a share of the box from its top.
 * @param {Float32Array} values - The ring buffer, as shares of the room between the zero line and the top of the box.
 * @param {number} head - Where the next sample will be written.
 * @param {number} count - How many samples it holds.
 * @param {string} color
 */
function traceRing( ctx, box, values, head, count, color ) {

	const n = values.length, m = Math.min( count, n ), { x, y, w, h, mid } = box;
	if ( m < 2 ) return;
	ctx.save();
	ctx.beginPath();
	ctx.rect( x, y - 1, w, h + 2 );
	ctx.clip();
	ctx.beginPath();
	for ( let k = 0; k < m; k ++ ) {

		const v = values[ ( head - m + k + n ) % n ], px = x + w * ( n - m + k ) / ( n - 1 ), py = y + h * mid - v * h * mid;
		k === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

	}

	ctx.lineWidth = 2;
	ctx.strokeStyle = color;
	ctx.stroke();
	ctx.restore();

}

/**
 * Lays out one of several trace boxes stacked in a column, each with room for its title above it.
 *
 * @param {Object} area - `x`, `y`, `w` and `h` of the column.
 * @param {number} rows
 * @param {number} i - Which box, from the top.
 * @param {Object} out - Receives `x`, `y`, `w` and `h` of the box.
 * @param {number} [mid=0.5] - Height of its zero line, as a share of the box from its top.
 * @return {Object} out
 */
function stack( area, rows, i, out, mid = 0.5 ) {

	const title = labelSize( 14 ) * 1.5, gap = 8, h = ( area.h - rows * title - ( rows - 1 ) * gap ) / rows;
	out.x = area.x;
	out.w = area.w;
	out.h = h;
	out.y = area.y + i * ( h + gap + title ) + title;
	out.mid = mid;
	return out;

}

/**
 * The frame of a trace box: a faint outline and the zero line, a title above it and the value of the top of the scale in its
 * top right corner.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} box - From `stack`.
 * @param {string} title
 * @param {string} scale
 * @param {string} color
 */
function traceBox( ctx, box, title, scale, color ) {

	const P = palette(), size = labelSize( 14 ), { x, y, w, h, mid } = box;
	ctx.save();
	ctx.strokeStyle = withAlpha( P.ink, 0.14 );
	ctx.lineWidth = 1;
	ctx.strokeRect( x + 0.5, y + 0.5, w - 1, h - 1 );
	ctx.restore();
	line( ctx, x, y + h * mid, x + w, y + h * mid, withAlpha( P.ink, 0.3 ), 1 );
	label( ctx, title, x, y - size * 0.45, { color, size, align: 'left', halo: 0 } );
	label( ctx, scale, x + w - 5, y + size * 0.8, { color: P.muted, size: labelSize( 13 ), align: 'right', weight: 400, halo: 0 } );

}

/**
 * Splits a figure into the part the model is drawn in and the part its traces are drawn in: beside the model when the figure
 * is wide, under it when it is narrow.
 *
 * @param {Figure} f
 * @param {number} share - Of the width, or of the height, that the model takes.
 * @param {Object} view - Receives the model's `width` and `height`; it starts at the top left.
 * @param {Object} box - Receives `x`, `y`, `w` and `h` of the traces.
 */
function split( f, share, view, box ) {

	const wide = f.width > 620 && f.width / f.height > 1.2, pad = 10;
	if ( wide ) {

		view.width = Math.round( f.width * share );
		view.height = f.height;
		box.x = view.width + pad;
		box.y = pad + labelSize( 15 );
		box.w = f.width - view.width - 2 * pad;
		box.h = f.height - box.y - pad;

	} else {

		// the play button sits at the bottom left, so the traces start to the right of it
		view.width = f.width;
		view.height = Math.round( f.height * share );
		box.x = 54;
		box.y = view.height + pad * 0.5;
		box.w = f.width - box.x - pad;
		box.h = f.height - box.y - pad;

	}

}

/** A world-space Z for a point of a part, which is its nearness to the viewer under the stage's camera. */
const _w = new Vector3();
function nearness( object, x, y, z ) {

	return _w.set( x, y, z ).applyMatrix4( object.matrixWorld ).z;

}

// --- one magnet and one loop --------------------------------------------------------------------------------------------------

/**
 * The magnet and the loop of the first figure, in millimetres. They are an illustration rather than parts of the hub: a
 * nickel-plated neodymium block magnet 10 by 10 by 20 with an assumed remanence of 1.2 T, its north face passing 5 above a
 * loop 24 across, with the loop's turns bundled so tightly that every one of them links the same flux.
 */
export const LOOP = { magnet: [ 10, 10, 20 ], remanence: 1.2, clear: 5, radius: 12, wire: 0.3, travel: 28, turns: 8 };

/** Where the turns of the bundle lie in its cross-section, packed round the first, mm out from the loop's radius and up. */
const BUNDLE = [[ 0, 0 ], [ 0.6, 0 ], [ - 0.6, 0 ], [ 0.3, 0.52 ], [ - 0.3, 0.52 ], [ 0.3, - 0.52 ], [ - 0.3, - 0.52 ], [ 0, 1.04 ]];

/**
 * The flux through the loop for each position of the magnet along its path, by summing the magnet's field over the disc of
 * the loop, worked out a few positions at a time so that the page stays smooth.
 */
class LoopFlux {

	constructor() {

		const { magnet, remanence } = LOOP;
		this.field = new Currents( 2 );
		this.centre = new Float64Array( 3 );
		this.field.magnet( [ 0, 0, 0 ], [ 0, - 1, 0 ], [ 1, 0, 0 ], [ magnet[ 0 ] * 1e-3, magnet[ 1 ] * 1e-3, magnet[ 2 ] * 1e-3 ], remanence, 24 );
		this.from = - LOOP.travel - 6;
		this.step = 0.25;
		this.count = Math.round( 2 * ( LOOP.travel + 6 ) / this.step ) + 1;
		/** Flux through one turn, Wb, with the field taken downwards through the loop. */
		this.flux = new Float64Array( this.count );
		/** Its rate of change along the path, Wb per metre. */
		this.slope = new Float64Array( this.count );
		this.done = 0;
		this.ready = false;
		this.peak = 0;
		this.steepest = 0;
		this._b = new Float64Array( 3 );

	}

	/** The flux through one turn with the magnet's middle at x along its path, mm. */
	_at( x ) {

		const rings = 14, around = 24, R = LOOP.radius * 1e-3, h = ( LOOP.clear + LOOP.magnet[ 2 ] / 2 ) * 1e-3, b = this._b;
		let sum = 0;
		for ( let i = 0; i < rings; i ++ ) {

			const r = R * ( i + 0.5 ) / rings, dA = TAU * r * R / rings / around;
			for ( let j = 0; j < around; j ++ ) {

				const a = TAU * ( j + 0.5 ) / around;
				// the loop lies at y = 0 and the magnet's middle is h above it; the field is read in the magnet's frame
				this.field.field( r * Math.cos( a ) - x * 1e-3, - h, r * Math.sin( a ), b );
				sum -= b[ 1 ] * dA;

			}

		}

		return sum;

	}

	/**
	 * @param {number} [ms=6]
	 * @return {boolean} Whether the table is complete.
	 */
	work( ms = 6 ) {

		if ( this.ready ) return true;
		const t0 = performance.now();
		while ( this.done < this.count && performance.now() - t0 < ms ) {

			this.flux[ this.done ] = this._at( this.from + this.done * this.step );
			this.done ++;

		}

		if ( this.done < this.count ) return false;
		for ( let i = 0; i < this.count; i ++ ) {

			const a = this.flux[ Math.max( 0, i - 1 ) ], b = this.flux[ Math.min( this.count - 1, i + 1 ) ], d = ( Math.min( this.count - 1, i + 1 ) - Math.max( 0, i - 1 ) ) * this.step * 1e-3;
			this.slope[ i ] = ( b - a ) / d;
			this.peak = Math.max( this.peak, Math.abs( this.flux[ i ] ) );
			this.steepest = Math.max( this.steepest, Math.abs( this.slope[ i ] ) );

		}

		this.ready = true;
		return true;

	}

	/** Reads a table at a position, mm, by straight lines between its entries. */
	read( table, x ) {

		const s = Math.max( 0, Math.min( this.count - 1.0001, ( x - this.from ) / this.step ) ), i = Math.floor( s );
		return table[ i ] + ( table[ i + 1 ] - table[ i ] ) * ( s - i );

	}

}

/** The magnet of the first figure, standing on its north face, painted red on its north half. */
function barMagnet( P ) {

	const [ wx, wz, h ] = LOOP.magnet, half = ( y0, y1 ) => parts.extrude( sculpt.roundedRectShape( - wx / 2, - wz / 2, wx / 2, wz / 2, 0.6 ), y1 - y0, { chamfer: 0.3 } ).rotateX( - Math.PI / 2 ).translate( 0, ( y0 + y1 ) / 2, 0 );
	const g = new Group();
	g.add( part( half( - h / 2, 0 ), P.c5 ), part( half( 0, h / 2 ), SOUTH ) );
	return g;

}

/** One turn of enamelled wire round the loop's circle, displaced across the bundle. */
function turnGeometry( du, dv ) {

	const pts = [], r = LOOP.wire;
	for ( let i = 0; i <= 16; i ++ ) {

		const a = i / 16 * TAU;
		pts.push( [ LOOP.radius + du + r * Math.cos( a ), dv + r * Math.sin( a ) ] );

	}

	return parts.revolve( pts, 96 );

}

// --- the oscilloscope of the strip figure ------------------------------------------------------------------------------------

/** How many times the strip figure's motion is slowed so that the eye can follow it. */
const SLOW = 40;

// --- the path of the flux through the stator --------------------------------------------------------------------------------

/**
 * A polyline resampled to points about `step` apart.
 *
 * @param {Array<Array<number>>} pts
 * @param {number} step
 * @return {Float32Array} x, y, z in turn.
 */
function resample( pts, step ) {

	const out = [ ...pts[ 0 ] ];
	for ( let i = 1; i < pts.length; i ++ ) {

		const a = pts[ i - 1 ], b = pts[ i ], n = Math.max( 1, Math.ceil( Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ], b[ 2 ] - a[ 2 ] ) / step ) );
		for ( let k = 1; k <= n; k ++ ) out.push( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k / n, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * k / n );

	}

	return Float32Array.from( out );

}

/**
 * The way the flux of one pair of poles goes round, in the unrolled frame, when a north pole stands over the claw at `x`:
 * out of the north magnet into that claw, along the claw to its root, down its plate to the core, along the core inside the
 * coil, up the other plate and its claw beside the first, up into the south magnet there and back through the steel ring.
 *
 * @param {number} x - The middle of a claw of the plate at −Z.
 * @param {number} dx - Where this line lies across the bundle, mm.
 * @return {Float32Array}
 */
function fluxPath( x, dx ) {

	const yRing = SON.magnet.outer + SON.ring / 2 - R0, yClaw = SON.claw.outer - SON.plate / 2 - R0, yCore = ( SON.core.inner + SON.core.outer ) / 2 - R0;
	const zp = ( PLATE_IN + PLATE_OUT ) / 2, a = x + dx, b = x + PITCH + dx, m = ( a + b ) / 2;
	const pts = [[ m, yRing, 0 ], [ a, yRing, 0 ], [ a, yClaw, 0 ], [ a, yClaw, - zp ], [ a, yCore, - zp ], [ b, yCore, zp ], [ b, yClaw, zp ], [ b, yClaw, 0 ], [ b, yRing, 0 ], [ m, yRing, 0 ]];
	return resample( sculpt.filletPath( pts, 1.0, 0.3 ), 0.4 );

}

/** Where along a flux path its direction is marked, as shares of its points. */
const MARKS = [ 0.08, 0.2, 0.34, 0.5, 0.66, 0.8, 0.92 ];

// --- eddy currents ------------------------------------------------------------------------------------------------------------

/**
 * Values for the rough estimate of the eddy currents, none of them published for the hub: the resistivity of silicon
 * transformer steel, Ω m, the thickness of the core's sheets, m, and the peak field in the core sleeve, T, which with the
 * sleeve's measured cross-section sets the flux through each turn of the coil.
 */
export const EDDY = { resistivity: 4.7e-7, sheet: 0.35e-3, field: 1.2 };

/** The peak flux through one turn of the coil, Wb. */
const TURN_FLUX = EDDY.field * Math.PI * ( SON.core.outer ** 2 - SON.core.inner ** 2 ) * 1e-6;

/**
 * Low-frequency estimates of the eddy currents and their mean losses in the plates and the core at a riding speed. A whole
 * plate is a shorted turn round the core: a circle in it outside the core links about half the core's flux, since the flux
 * turns from the plate into the core within the plate's thickness. A slit plate still has the eddies within its own sheet,
 * driven by the flux running radially through it, π² f² B² d² / 6ρ for each cubic metre. A solid core sleeve carries rings of
 * current that each link the flux inside them; a laminated one only the eddies within each sheet.
 *
 * @param {number} kmh
 * @param {Object} out - Receives the losses in W, `plateRing` and `plateSheet` for each plate, `coreSolid`, `coreSheet`, and
 *     the peak currents in A, `plateCurrent` round each whole plate and `coreCurrent` round the solid core.
 * @return {Object} out
 */
export function eddyLosses( kmh, out ) {

	const f = frequency( kmh ), w = TAU * f, rho = EDDY.resistivity, phi = TURN_FLUX, t = SON.plate * 1e-3;
	const ri = SON.core.outer * 1e-3, ro = BEND * 1e-3, a = SON.core.inner * 1e-3, b = ri, len = 2 * PLATE_IN * 1e-3;
	out.plateRing = ( w * phi / 2 ) ** 2 * t * Math.log( ro / ri ) / ( 4 * Math.PI * rho );
	out.plateCurrent = w * phi / 2 * t * Math.log( ro / ri ) / ( TAU * rho );
	out.plateSheet = Math.PI * t * f * f * phi * phi * Math.log( ro / ri ) / ( 12 * rho );
	let loss = 0, current = 0;
	const n = 60, dr = ( b - a ) / n;
	for ( let k = 0; k < n; k ++ ) {

		const r = a + ( k + 0.5 ) * dr, e = w * phi * ( r * r - a * a ) / ( b * b - a * a );
		loss += e * e * len * dr / ( 4 * Math.PI * rho * r );
		current += e * len * dr / ( TAU * rho * r );

	}

	out.coreSolid = loss;
	out.coreCurrent = current;
	out.coreSheet = Math.PI ** 2 * f * f * EDDY.field ** 2 * EDDY.sheet ** 2 / ( 6 * rho ) * Math.PI * ( b * b - a * a ) * len;
	return out;

}

/**
 * The generator's own idle loss, W, read from the maker's curves as the hub's input with the lights off less that of a
 * plain front hub, which the maker gives from 12.5 km/h; it is iron loss and the generator's share of the friction together.
 *
 * @param {number} kmh
 * @return {number} W, or NaN below 12.5 km/h.
 */
export function generatorIdle( kmh ) {

	// at 12.5, 15, 17.5 and so on to 30 km/h
	const off = [ 0.45, 0.64, 0.77, 0.91, 1.07, 1.23, 1.36, 1.50 ], plain = [ 0.27, 0.33, 0.36, 0.42, 0.48, 0.52, 0.56, 0.62 ];
	if ( kmh < 12.5 || kmh > 30 ) return NaN;
	const s = Math.min( 6.9999, ( kmh - 12.5 ) / 2.5 ), i = Math.floor( s ), u = s - i;
	return off[ i ] - plain[ i ] + ( off[ i + 1 ] - plain[ i + 1 ] - off[ i ] + plain[ i ] ) * u;

}

// --- the air gap ---------------------------------------------------------------------------------------------------------------

/**
 * The slice of the unrolled ring that the air-gap figure solves, in mm, with the radial direction as the section's X and the
 * direction along the ring as its Y. The claws are cut through the middle of the hub, where each is half way between its root
 * and tip widths, and drawn as deep as the measured claw band; the
 * plates and the core that carry the flux on from one claw to the next are stood in for by a block of iron under the claws,
 * since in the hub that path runs out of the slice. The remanence is assumed, as the grade of the magnets is not published.
 */
export const SLICE = { clawTop: - 2, clawBottom: - 2 - ( SON.claw.outer - SON.claw.inner ), base: - 11, claw: ( SON.claw.root + SON.claw.tip ) / 2 * Math.PI / 180 * SON.claw.outer, remanence: 1.2, poles: 7 };

/**
 * The materials of the slice for a gap and with or without the steel ring.
 *
 * @param {number} gap - mm.
 * @param {boolean} ring
 * @return {function(number, number, Float64Array):void}
 */
function sliceMaterials( gap, ring ) {

	const m0 = SLICE.clawTop + gap, m1 = m0 + ( SON.magnet.outer - SON.magnet.inner ), reach = SLICE.poles / 2 * PITCH;
	return ( x, y, out ) => {

		const along = Math.abs( y );
		if ( along > reach ) return;
		const k = Math.round( along / PITCH ), local = along - k * PITCH;
		if ( x >= m0 && x <= m1 && Math.abs( local ) < PITCH / 2 - SON.magnet.gap / 2 ) {

			// the north magnets, at even k, are magnetised towards the claws
			out[ 0 ] = 1 / 1.05;
			out[ 1 ] = ( k % 2 === 0 ? - 1 : 1 ) * SLICE.remanence;

		} else if ( ring && x > m1 && x <= m1 + SON.ring ) out[ 0 ] = 1e-3;
		else if ( x <= SLICE.clawTop && x >= SLICE.clawBottom && Math.abs( local ) <= SLICE.claw / 2 ) out[ 0 ] = 1e-3;
		else if ( x < SLICE.clawBottom && x >= SLICE.base ) out[ 0 ] = 1e-3;

	};

}

/**
 * The flux function of a solved section at a point, by straight lines between its nodes, taken as odd across y = 0.
 *
 * @param {CrossSection} section
 * @param {Float64Array} A
 * @param {number} x
 * @param {number} y
 * @return {number}
 */
function fluxAt( section, A, x, y ) {

	const { xs, ys, nx } = section, i = CrossSection.cell( xs, x ), j = CrossSection.cell( ys, Math.abs( y ) ), k = j * nx + i;
	const u = ( x - xs[ i ] ) / ( xs[ i + 1 ] - xs[ i ] ), v = ( Math.abs( y ) - ys[ j ] ) / ( ys[ j + 1 ] - ys[ j ] );
	const value = ( A[ k ] * ( 1 - u ) + A[ k + 1 ] * u ) * ( 1 - v ) + ( A[ k + nx ] * ( 1 - u ) + A[ k + nx + 1 ] * u ) * v;
	return y < 0 ? - value : value;

}

/** The flux per millimetre of the hub's length that enters the claw under a north magnet, T mm. */
const clawFlux = ( section, A ) => 2 * Math.abs( fluxAt( section, A, SLICE.clawTop - 0.05, SLICE.claw / 2 ) );

/**
 * Field lines of a solved slice as contours of its flux function, as pieces from one point to another with an opacity, in
 * the section's own coordinates and mirrored across y = 0, for the part of the slice from x0 to x1 and out to `along`.
 *
 * @param {CrossSection} section
 * @param {number} step - Flux between lines, T mm.
 * @param {Float32Array} out - Receives x0, y0, x1, y1 and an opacity for each piece.
 * @param {number} x0
 * @param {number} x1
 * @param {number} along
 * @return {number} The number of pieces.
 */
function sliceContours( section, step, out, x0, x1, along ) {

	const { xs, ys, nx, ny, A } = section, px = [ 0, 0, 0, 0 ], py = [ 0, 0, 0, 0 ], most = Math.floor( out.length / 5 );
	let count = 0;
	const put = ( ax, ay, bx, by, f ) => {

		if ( count + 2 > most ) return;
		for ( let side = 1; side >= - 1; side -= 2 ) {

			const o = count * 5;
			out[ o ] = ax;
			out[ o + 1 ] = ay * side;
			out[ o + 2 ] = bx;
			out[ o + 3 ] = by * side;
			out[ o + 4 ] = f;
			count ++;

		}

	};

	for ( let j = 0; j < ny - 1 && ys[ j ] < along; j ++ ) for ( let i = 0; i < nx - 1; i ++ ) {

		if ( xs[ i + 1 ] < x0 || xs[ i ] > x1 ) continue;
		const k = j * nx + i, a0 = A[ k ], a1 = A[ k + 1 ], a2 = A[ k + nx + 1 ], a3 = A[ k + nx ];
		const lo = Math.min( a0, a1, a2, a3 ), hi = Math.max( a0, a1, a2, a3 ), l0 = Math.ceil( lo / step - 0.5 ), l1 = Math.floor( hi / step - 0.5 );
		if ( l1 < l0 ) continue;
		const xa = xs[ i ], xb = xs[ i + 1 ], ya = ys[ j ], yb = ys[ j + 1 ];
		const bx = ( a3 - a0 + a2 - a1 ) / ( 2 * ( yb - ya ) ), by = ( a1 - a0 + a2 - a3 ) / ( 2 * ( xb - xa ) ), f = strength( Math.hypot( bx, by ), 0.03, 0.35 );
		if ( f <= 0.01 ) continue;
		for ( let l = l0; l <= l1; l ++ ) {

			const v = ( l + 0.5 ) * step;
			let n = 0;
			if ( ( a0 - v ) * ( a1 - v ) < 0 ) {

				px[ n ] = xa + ( xb - xa ) * ( v - a0 ) / ( a1 - a0 );
				py[ n ++ ] = ya;

			}

			if ( ( a1 - v ) * ( a2 - v ) < 0 ) {

				px[ n ] = xb;
				py[ n ++ ] = ya + ( yb - ya ) * ( v - a1 ) / ( a2 - a1 );

			}

			if ( ( a2 - v ) * ( a3 - v ) < 0 ) {

				px[ n ] = xb + ( xa - xb ) * ( v - a2 ) / ( a3 - a2 );
				py[ n ++ ] = yb;

			}

			if ( ( a3 - v ) * ( a0 - v ) < 0 ) {

				px[ n ] = xa;
				py[ n ++ ] = yb + ( ya - yb ) * ( v - a3 ) / ( a0 - a3 );

			}

			if ( n === 2 ) put( px[ 0 ], py[ 0 ], px[ 1 ], py[ 1 ], f );
			else if ( n === 4 ) {

				put( px[ 0 ], py[ 0 ], px[ 1 ], py[ 1 ], f );
				put( px[ 2 ], py[ 2 ], px[ 3 ], py[ 3 ], f );

			}

		}

	}

	return count;

}

// --- figures ------------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'ind-loop',
		title: 'One magnet and one loop',
		text: 'Slide a magnet with its <span class="naz-c5">north pole</span> down past a loop of wire and the <span class="naz-c3">flux</span> through the loop rises and falls, while the <span class="naz-c1">voltage</span> between the loop\'s ends follows the slope of that curve times the number of turns, so that doubling either the speed or the turns doubles the peak voltage, which is Faraday\'s law with nothing else in the way, worked out here from the field of a 10 by 10 by 20 millimetre neodymium magnet, assumed to be magnetised to 1.2 tesla, passing 5 millimetres above a loop 24 millimetres across.',
		controls: [ 'slider', 'slider' ],
		build( container, speedEl, turnsEl ) {

			const P = palette(), s = stage( { euler: [ 0.5, - 0.45, 0 ] } ), centre = new Vector3( 0, 6, 0 );
			const magnet = barMagnet( P ), lift = LOOP.clear + LOOP.magnet[ 2 ] / 2;
			magnet.position.y = lift;
			const turns = BUNDLE.map( ( [ u, v ] ) => part( turnGeometry( u, v ), COPPER, { threshold: 70 } ) );
			// the two ends of the loop, brought out side by side towards the viewer
			const leads = [ - 1, 1 ].map( ( k ) => part( sculpt.sweep( sculpt.filletPath( [[ k * 1.2, 0, LOOP.radius - 0.3 ], [ k * 1.2, 0, LOOP.radius + 4 ], [ k * 1.2, - 3, LOOP.radius + 9 ], [ k * 1.2, - 3, LOOP.radius + 16 ]], 2.5 ), LOOP.wire, { around: 10, up: [ 1, 0, 0 ] } ), COPPER, { threshold: 70 } ) );
			const disc = new Mesh( new CircleGeometry( LOOP.radius - 0.4, 64 ).rotateX( - Math.PI / 2 ), new MeshBasicMaterial( { color: P.c3, transparent: true, premultipliedAlpha: true, opacity: 0, depthWrite: false, side: DoubleSide } ) );
			s.root.add( magnet, disc, ...turns, ...leads );
			magnet.position.x = LOOP.travel;
			const keep = keeper( s.root, centre );
			magnet.position.x = 0;
			const lines = new FieldLines( 9000, { color: P.c3, width: 1.2 } );
			magnet.add( lines );

			// the magnet's field lines, traced once in its own frame and carried along with it
			const flux = new LoopFlux(), field = flux.field, buffer = new Float32Array( 3 * 1200 ), fades = new Float32Array( 1200 ), point = new Float64Array( 3 );
			const queue = [], bounds = [ - 0.03, - 0.03, - 0.03, 0.03, 0.03, 0.03 ];
			const seed = ( x, z ) => () => {

				const o = { step: 2e-4, maxStep: 1.2e-3, tolerance: 4e-7, sink: 0, close: 3e-4, bounds };
				const n = traceFieldLine( field, x * 1e-3, - LOOP.magnet[ 2 ] / 2 * 1e-3 - 4e-5, z * 1e-3, buffer, o );
				for ( let i = 0; i < n; i ++ ) {

					field.field( buffer[ i * 3 ], buffer[ i * 3 + 1 ], buffer[ i * 3 + 2 ], point );
					const d = Math.hypot( buffer[ i * 3 ], buffer[ i * 3 + 1 ], buffer[ i * 3 + 2 ] ) * 1e3;
					fades[ i ] = strength( Math.hypot( point[ 0 ], point[ 1 ], point[ 2 ] ), 1.5e-3, 0.04 ) * ( 1 - smoothstep( 12, 18, d ) );

				}

				lines.add( buffer, n, fades, 1e3 );
				lines.commit();

			};

			for ( const x of [ - 4.2, - 2.8, - 1.4, 0, 1.4, 2.8, 4.2 ] ) queue.push( seed( x, 0 ) );
			for ( const z of [ - 4.2, - 2.1, 2.1, 4.2 ] ) queue.push( seed( 0, z ) );

			const N = 240, history = 2.0, fluxTrace = new Float32Array( Math.round( history * N ) ), voltTrace = new Float32Array( fluxTrace.length );
			const state = { x: - LOOP.travel, dir: 1, head: 0, count: 0, lambda: 0, e: 0, shown: 0 };
			const view = { width: 1, height: 1 }, box = { x: 0, y: 0, w: 0, h: 0 }, top = {}, low = {}, at = new Projection();
			const peakReading = reading( 'peak voltage  {0} mV', 2 ), voltReading = reading( '{0} mV', 2 ), fluxReading = reading( 'flux through the loop  {0} µWb', 1 );
			const fig = new Figure( container, {
				aspect: shape( 1.35 ),
				animated: true,
				fixedStep: 1 / N,
				control: s.control,
				label: 'A bar magnet sliding back and forth just above a loop of copper wire, with the flux through the loop and the voltage across its ends plotted against time',
				params: { speed: 0.2, turns: 4 },
				update( f ) {

					if ( queue.length > 0 ) {

						const t0 = performance.now();
						while ( queue.length > 0 && performance.now() - t0 < 6 ) queue.shift()();

					}

					if ( ! flux.ready ) flux.work( 6 );
					else state.shown = Math.min( 1, state.shown + 1 / 30 );
					f.invalidate();

				},
				step( f, h ) {

					if ( ! flux.ready ) return;
					const v = f.params.speed, n = f.params.turns;
					state.x += state.dir * v * 1e3 * h;
					if ( state.x > LOOP.travel ) {

						state.x = 2 * LOOP.travel - state.x;
						state.dir = - 1;

					} else if ( state.x < - LOOP.travel ) {

						state.x = - 2 * LOOP.travel - state.x;
						state.dir = 1;

					}

					// Faraday's law: the voltage is the turns times the rate at which the flux through each changes
					state.lambda = n * flux.read( flux.flux, state.x );
					state.e = - n * flux.read( flux.slope, state.x ) * v * state.dir;
					fluxTrace[ state.head ] = state.lambda / ( LOOP.turns * flux.peak * 1.1 );
					voltTrace[ state.head ] = state.e / ( LOOP.turns * 0.5 * flux.steepest * 1.1 );
					state.head = ( state.head + 1 ) % fluxTrace.length;
					state.count ++;

				},
				draw( f, ctx ) {

					split( f, 0.56, view, box );
					magnet.position.x = state.x;
					disc.material.opacity = 0.5 * Math.abs( state.lambda ) / ( LOOP.turns * Math.max( 1e-12, flux.peak ) );
					for ( let i = 0; i < turns.length; i ++ ) turns[ i ].visible = i < f.params.turns;
					s.frame( view, keep( view, 47 ), centre );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					lines.fadeTo( queue.length === 0 ? 1 : 0 );
					at.set( view, s.root, s.camera );
					const size = labelSize( 15 );
					// the reading at the ends of the leads, where a meter would be joined
					const lx = at.x( 0, - 3, LOOP.radius + 17 ), ly = at.y( 0, - 3, LOOP.radius + 17 );
					circle( ctx, lx, ly, 2.6, P.ink );
					write( ctx, voltReading( state.e * 1e3 ), lx, ly + size * 1.2, P.c1, size );
					if ( ! flux.ready ) {

						note( ctx, 0, 'working out the flux', P.muted );
						return;

					}

					stack( box, 2, 0, top, 0.82 );
					stack( box, 2, 1, low );
					ctx.save();
					ctx.globalAlpha = state.shown;
					traceBox( ctx, top, fluxReading( state.lambda * 1e6 ), `top ${ ( LOOP.turns * flux.peak * 1.1 * 1e6 ).toFixed( 0 ) } µWb`, P.c3 );
					traceRing( ctx, top, fluxTrace, state.head, state.count, P.c3 );
					traceBox( ctx, low, peakReading( f.params.turns * f.params.speed * flux.steepest * 1e3 ), `top ${ ( LOOP.turns * 0.5 * flux.steepest * 1.1 * 1e3 ).toFixed( 1 ) } mV`, P.c1 );
					traceRing( ctx, low, voltTrace, state.head, state.count, P.c1 );
					label( ctx, `the last ${ history.toFixed( 0 ) } seconds`, low.x + low.w - 5, low.y + low.h - 5, { color: P.muted, size: labelSize( 13 ), align: 'right', baseline: 'bottom', weight: 400, halo: 0 } );
					ctx.restore();

				}
			} );
			fig.slider( speedEl, 'speed', { label: 'Speed of the magnet', map: ( t ) => 0.05 + t * 0.45, unmap: ( v ) => ( v - 0.05 ) / 0.45, color: P.c5, format: ( t ) => `${ ( 0.05 + t * 0.45 ).toFixed( 2 ) } metres a second` } );
			fig.slider( turnsEl, 'turns', { label: 'Turns in the loop', map: ( t ) => 1 + Math.round( t * ( LOOP.turns - 1 ) ), unmap: ( n ) => ( n - 1 ) / ( LOOP.turns - 1 ), color: P.c1, format: ( t ) => {

				const n = 1 + Math.round( t * ( LOOP.turns - 1 ) ); return n === 1 ? '1 turn' : `${ n } turns`;

			} } );
			return fig;

		}
	},
	{
		id: 'ind-poles',
		title: 'Twenty-six poles and one coil',
		text: 'The hub\'s ring of magnets, unrolled flat here, carries 13 <span class="naz-c5">north</span> and 13 south poles in turn over a row of claws that come alternately from the <span class="naz-c0">plate at one end</span> of the coil and the <span class="naz-c2">plate at the other</span>, so that while the north poles stand over one plate\'s claws the <span class="naz-c3">flux</span> runs down into that plate, along the core inside the coil and out through the other plate, and one pole pitch later every claw faces the opposite pole and the flux through the coil has turned round, which, once the strip is rolled back into the hub, gives 13 cycles of <span class="naz-c1">alternating voltage</span> for every turn of the wheel, about 1.64 hertz and 1 volt for each kilometre an hour, drawn here as a sine wave because the true shape has not been published and shown forty times slower than it happens.',
		controls: [ 'slider', 'slider' ],
		build( container, rollEl, speedEl ) {

			const P = palette(), s = stage( { euler: [ 0.42, - 0.42, 0 ] } ), m = generatorParts( P ), meshes = Object.values( m );
			s.root.add( ...meshes );
			const rolls = meshes.map( ( mesh ) => new Rollable( mesh, mesh === m.north || mesh === m.south ? PITCH : 0 ) );
			const flat = ( SON.core.inner + SON.magnet.outer + SON.ring ) / 2 - R0, state = { theta: 0, head: 0, count: 0, bent: - 1 };
			const bend = ( t ) => smoothstep( 0, 1, t ) / R0, shift = () => PITCH * state.theta / Math.PI;
			const pose = ( t ) => {

				for ( const r of rolls ) r.set( bend( t ), r.period ? shift() : 0 );

			};

			const centreAt = ( t, c ) => c.set( 0, flat + ( - R0 - flat ) * smoothstep( 0, 1, t ), 0 );
			const keep = rollKeeper( s.root, pose, centreAt );

			// the paths of the flux of three pairs of poles in the middle of the strip
			const paths = [];
			for ( const j of [ - 1, 0, 1 ] ) for ( const dx of [ 0 ] ) {

				const p = fluxPath( - PITCH / 2 + j * 2 * PITCH, dx );
				paths.push( { flat: p, bent: new Float32Array( p.length ), n: p.length / 3, ones: new Float32Array( p.length / 3 ).fill( 1 ) } );

			}

			const lines = new FieldLines( 4000, { color: P.c3, width: 1.6 } );
			lines.material.depthTest = false;
			lines.renderOrder = 20;
			s.root.add( lines );
			const rebend = ( kappa ) => {

				lines.clear();
				for ( const p of paths ) {

					for ( let i = 0; i < p.n; i ++ ) {

						rollPoint( p.flat[ i * 3 ], p.flat[ i * 3 + 1 ], kappa, p.bent, i * 3 );
						p.bent[ i * 3 + 2 ] = p.flat[ i * 3 + 2 ];

					}

					lines.add( p.bent, p.n, p.ones );

				}

				lines.commit();

			};

			const N = 240, fluxTrace = new Float32Array( 960 ), voltTrace = new Float32Array( 960 ), at = new Projection(), centre = new Vector3(), letter = new Float64Array( 2 );
			const view = { width: 1, height: 1 }, box = { x: 0, y: 0, w: 0, h: 0 }, top = {}, low = {};
			const fluxReading = reading( 'flux through the coil  {0} Wb-turns', 3 ), voltReading = reading( 'voltage with nothing connected  {0} V rms, {1} Hz', 1, 1 );
			const fig = new Figure( container, {
				aspect: shape( 1.15 ),
				animated: true,
				fixedStep: 1 / N,
				control: s.control,
				label: 'The hub\'s ring of 26 magnets and the claws, plates, core and coil inside it, unrolled into a flat strip and rolled up again, with the path of the flux and the voltage of the coil',
				params: { roll: 0, kmh: 15 },
				step( f, h ) {

					const w = TAU * frequency( f.params.kmh );
					state.theta = ( state.theta + w * h / SLOW ) % ( SON.poles * Math.PI );
					fluxTrace[ state.head ] = Math.cos( state.theta ) / 1.12;
					voltTrace[ state.head ] = SON.linkage * w * Math.sin( state.theta ) / 60;
					state.head = ( state.head + 1 ) % fluxTrace.length;
					state.count ++;

				},
				draw( f, ctx ) {

					split( f, 0.64, view, box );
					const t = f.params.roll, kappa = bend( t );
					pose( t );
					if ( state.bent !== kappa ) {

						state.bent = kappa;
						rebend( kappa );

					}

					s.frame( view, keep( view, t, centre ), centre );
					const c = Math.cos( state.theta );
					lines.fadeTo( 0.9 * Math.pow( Math.abs( c ), 0.6 ) );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					at.set( view, s.root, s.camera );

					// the direction of the flux along each path
					const size = 5 + 2 * Math.min( 1, view.width / 600 );
					for ( const p of paths ) for ( const share of MARKS ) {

						const i = Math.floor( share * ( p.n - 2 ) ) * 3, j = c >= 0 ? i + 3 : i - 3, b = p.bent;
						chevron( ctx, at.x( b[ i ], b[ i + 1 ], b[ i + 2 ] ), at.y( b[ i ], b[ i + 1 ], b[ i + 2 ] ), at.x( b[ j ], b[ j + 1 ], b[ j + 2 ] ), at.y( b[ j ], b[ j + 1 ], b[ j + 2 ] ), P.c3, size, Math.abs( c ) );

					}

					// the poles nearest the middle of the strip, named as they pass
					const lsize = labelSize( 15 ), middle = ( SON.magnet.inner + SON.magnet.outer ) / 2 - R0, front = SON.magnet.length / 2 + 0.2;
					for ( let i = 0; i < SON.poles; i ++ ) {

						const x = ( ( ( poleAt( i ) + shift() + LENGTH / 2 ) % LENGTH ) + LENGTH ) % LENGTH - LENGTH / 2, alpha = 1 - smoothstep( 1.2 * PITCH, 1.9 * PITCH, Math.abs( x ) );
						if ( alpha <= 0 ) continue;
						rollPoint( x, middle, kappa, letter, 0 );
						write( ctx, i % 2 === 0 ? 'N' : 'S', at.x( letter[ 0 ], letter[ 1 ], front ), at.y( letter[ 0 ], letter[ 1 ], front ), i % 2 === 0 ? P.c5 : P.text, lsize, 'center', alpha );

					}

					note( ctx, 0, 'slowed forty times', P.muted );
					const w = TAU * frequency( f.params.kmh );
					stack( box, 2, 0, top );
					stack( box, 2, 1, low );
					traceBox( ctx, top, fluxReading( SON.linkage * c ), 'top 0.15', P.c3 );
					traceRing( ctx, top, fluxTrace, state.head, state.count, P.c3 );
					traceBox( ctx, low, voltReading( SON.linkage * w / Math.SQRT2, frequency( f.params.kmh ) ), 'top 60 V', P.c1 );
					traceRing( ctx, low, voltTrace, state.head, state.count, P.c1 );
					label( ctx, 'the last tenth of a second', low.x + low.w - 5, low.y + low.h - 5, { color: P.muted, size: labelSize( 13 ), align: 'right', baseline: 'bottom', weight: 400, halo: 0 } );

				}
			} );
			fig.slider( rollEl, 'roll', { label: 'How far the strip is rolled up', color: P.c0, format: ( t ) => t < 0.01 ? 'unrolled flat' : ( t > 0.99 ? 'rolled into the hub' : `${ Math.round( t * 100 ) } percent rolled up` ) } );
			fig.slider( speedEl, 'kmh', { label: 'Riding speed', map: ( t ) => t * 40, unmap: ( v ) => v / 40, color: P.c1, format: ( t ) => `${ ( t * 40 ).toFixed( 1 ) } km/h` } );
			return fig;

		}
	},
	{
		id: 'ind-eddy',
		title: 'Slits and thin sheets',
		text: 'Because the flux in the core turns round dozens of times a second, any closed ring of metal round it is one more turn of the winding with its ends joined, so a whole claw plate or a solid core would carry <span class="naz-c1">eddy currents</span> round the axle that do nothing but warm the iron, and the slit across each plate and the core built up from thin sheets break those rings, which is shown here as a rough estimate, since the hub\'s iron losses have not been published part by part, made by assuming 1.2 tesla in the core, plates 1.4 millimetres thick, sheets 0.35 millimetres thick and the resistivity of silicon steel.',
		controls: [ 'segmented', 'slider' ],
		build( container, kindEl, speedEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.62, 0 ] } ), hub = new Group(), bent = new Group(), iron = '#BFC5CC';
			const { core, coil } = SON, w = coil.length / 2 - coil.cheek;
			hub.rotation.z = Math.PI; // the slits at the top, where they can be seen
			bent.position.y = R0;
			hub.add( bent );
			s.root.add( hub );
			const bentPart = ( geometry, color, options ) => {

				const mesh = part( geometry, color, options );
				new Rollable( mesh ).set( 1 / R0 );
				bent.add( mesh );
				return mesh;

			};

			bentPart( parts.assemble( [ ...clawsGeometry( - 1 ), ...clawsGeometry( 1 ) ] ), iron );
			const slit = [ bentPart( discGeometry( - 1, SON.claw.slit ), iron, { ghost: 0.4 } ), bentPart( discGeometry( 1, SON.claw.slit ), iron, { ghost: 0.4 } ) ];
			const whole = [ part( annulus( core.inner, BEND, - PLATE_OUT, - PLATE_IN ), iron, { ghost: 0.4 } ), part( annulus( core.inner, BEND, PLATE_IN, PLATE_OUT ), iron, { ghost: 0.4 } ) ];
			const sheets = [];
			for ( let k = 0; k < 48; k ++ ) {

				const x0 = - LENGTH / 2 + k * LENGTH / 48;
				sheets.push( slab( x0 + 0.35, x0 + LENGTH / 48 - 0.35, core.inner - R0, core.outer - R0, - PLATE_IN, PLATE_IN, 1 ) );

			}

			const laminated = bentPart( parts.assemble( sheets ), LAMINATION ), solid = part( annulus( core.inner, core.outer, - PLATE_IN, PLATE_IN ), LAMINATION );
			hub.add( ...whole, solid, part( annulus( coil.inner, coil.outer, - w, w ), COPPER, { ghost: 0.22 } ), part( annulus( SON.axle - 1.2, SON.axle, - 22, 22 ), STEEL ) );
			const keep = keeper( s.root, new Vector3() );

			// rings of moving charge drawn where the currents flow: on the outer face of each plate and round the core
			const rings = [];
			for ( const side of [ - 1, 1 ] ) for ( const r of [ 10, 14.5, 19 ] ) rings.push( { r, z: side * ( PLATE_OUT + 0.05 ), side, plate: true, n: Math.round( TAU * r / 3.4 ) } );
			for ( const z of [ - 7.5, - 2.5, 2.5, 7.5 ] ) rings.push( { r: core.outer + 0.15, z, side: 0, plate: false, n: Math.round( TAU * ( core.outer + 0.15 ) / 2.2 ) } );
			const loss = {}, state = { theta: 0, phase: 0, plate: 0, core: 0 }, at = new Projection(), view = { width: 1, height: 1 }, box = { x: 0, y: 0, w: 0, h: 0 };
			const rows = [ reading( 'loss in the two plates  {0} mW', 1 ), reading( 'loss in the core  {0} mW', 1 ), reading( 'together  {0} mW', 1 ), reading( 'the whole generator, from its maker  {0} mW', 0 ) ];
			const fig = new Figure( container, {
				aspect: shape( 1.2 ),
				animated: true,
				fixedStep: 1 / 240,
				control: s.control,
				label: 'The claw plates and core of the hub, whole or slit and laminated, with the eddy currents that circle the axle in them',
				params: { kind: 0, kmh: 15 },
				step( f, h ) {

					const wE = TAU * frequency( f.params.kmh );
					state.theta = ( state.theta + wE * h / SLOW ) % TAU;
					// the charge drifts back and forth as the current follows the changing flux
					state.phase += Math.sin( state.theta ) * h * 1.4;
					state.plate += ( ( f.params.kind === 0 ? 1 : 0 ) - state.plate ) * Math.min( 1, h * 6 );
					state.core += ( ( f.params.kind < 2 ? 1 : 0 ) - state.core ) * Math.min( 1, h * 6 );

				},
				draw( f, ctx ) {

					const kind = f.params.kind;
					for ( const m of slit ) m.visible = kind > 0;
					for ( const m of whole ) m.visible = kind === 0;
					laminated.visible = kind === 2;
					solid.visible = kind < 2;
					split( f, 0.7, view, box );
					s.frame( view, keep( view, 30 ), null );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					at.set( view, hub, s.camera );
					for ( const ring of rings ) {

						const amount = ring.plate ? state.plate : state.core;
						if ( amount <= 0.01 ) continue;
						// a plate's charges show on the face turned to the viewer, the core's on its near side
						const facing = ring.plate ? smoothstep( 0, 0.4, nearness( hub, 0, 0, ring.z + ring.side ) - nearness( hub, 0, 0, ring.z ) ) : 1;
						if ( facing <= 0.01 ) continue;
						const centreZ = nearness( hub, 0, 0, ring.z );
						for ( let i = 0; i < ring.n; i ++ ) {

							const a = ( i / ring.n ) * TAU + state.phase * ( ring.plate ? 1 : 2.2 ), x = ring.r * Math.cos( a ), y = ring.r * Math.sin( a );
							const front = ring.plate ? 1 : smoothstep( - 0.5, 1.5, nearness( hub, x, y, ring.z ) - centreZ );
							const alpha = amount * facing * front;
							if ( alpha > 0.02 ) circle( ctx, at.x( x, y, ring.z ), at.y( x, y, ring.z ), 2.3, withAlpha( P.c1, alpha ) );

						}

					}

					// the readings, worked out from the speed and the parts chosen
					eddyLosses( f.params.kmh, loss );
					const plates = 2 * ( loss.plateSheet + ( kind === 0 ? loss.plateRing : 0 ) ), cores = kind < 2 ? loss.coreSolid : loss.coreSheet, size = labelSize( 15 ), gap = size * 1.45;
					const idle = generatorIdle( f.params.kmh ), x = box.x, y0 = box.y + size;
					write( ctx, rows[ 0 ]( plates * 1e3 ), x, y0, P.c1, size, 'left' );
					write( ctx, rows[ 1 ]( cores * 1e3 ), x, y0 + gap, P.c1, size, 'left' );
					write( ctx, rows[ 2 ]( ( plates + cores ) * 1e3 ), x, y0 + 2 * gap, P.text, size, 'left' );
					write( ctx, isNaN( idle ) ? 'the maker\'s figures start at 12.5 km/h' : rows[ 3 ]( idle * 1e3 ), x, y0 + 3 * gap, P.muted, size, 'left' );

				}
			} );
			fig.segmented( kindEl, 'kind', [ 'Solid iron', 'Slit plates', 'Slit plates, laminated core' ], { label: 'How the iron is made' } );
			fig.slider( speedEl, 'kmh', { label: 'Riding speed', map: ( t ) => t * 40, unmap: ( v ) => v / 40, color: P.c1, format: ( t ) => `${ ( t * 40 ).toFixed( 1 ) } km/h` } );
			return fig;

		}
	},
	{
		id: 'ind-gap',
		title: 'A thin air gap',
		text: 'The magnets have to drive their <span class="naz-c3">flux</span> across the <span class="naz-c4">air gap</span> into the claws, and air carries flux far less readily than iron, so in this slice through the middle of the unrolled ring, worked out with the magnets assumed to be magnetised to 1.2 tesla and the plates and core beneath the claws stood in for by a block of iron, the field falls quickly as the gap opens beyond the hub\'s half a millimetre, and it falls further still without the copper-plated <span class="naz-c1">steel ring</span> that carries the flux behind the magnets from each pole to the next.',
		controls: [ 'slider', 'segmented' ],
		build( container, gapEl, ringEl ) {

			const P = palette(), section = new CrossSection( { step: 0.1, fine: 11, outer: 30, grow: 1.12 } ), base = new CrossSection( { step: 0.1, fine: 11, outer: 30, grow: 1.12 } );
			base.setMaterials( sliceMaterials( 0.5, true ) );
			const pieces = new Float32Array( 5 * 60000 ), b = new Float64Array( 2 ), half = 1.5 * PITCH, thick = SON.magnet.outer - SON.magnet.inner;
			const state = { key: '', count: 0, ready: false, field: 0, flux: 0, reference: 0, shown: 0 };
			const fieldReading = reading( 'field across the gap at the middle of a pole  {0} T', 2 ), voltReading = reading( 'voltage at 15 km/h with nothing connected  about {0} V rms', 1 ), gapReading = reading( '{0} mm', 2 );
			const fig = new Figure( container, {
				aspect: shape( 1.6 ),
				simulated: true,
				settled: () => state.ready && state.shown >= 1,
				label: 'A slice through the magnets, the air gap and the claws of the unrolled hub, with the field lines of the magnets crossing the gap',
				params: { gap: 0.5, ring: 0 },
				update( f, dt ) {

					const key = f.params.gap.toFixed( 3 ) + f.params.ring;
					if ( key !== state.key ) {

						state.key = key;
						state.ready = false;
						section.setMaterials( sliceMaterials( f.params.gap, f.params.ring === 0 ) );

					}

					if ( ! state.ready ) {

						if ( base.solve( 5 ) && section.solve( 7 ) ) {

							state.ready = true;
							state.shown = 0;
							state.reference = clawFlux( base, base.A );
							state.count = sliceContours( section, 0.3, pieces, SLICE.clawBottom - 1.5, SLICE.clawTop + 3 + thick + SON.wall + 0.5, half + 0.6 );
							section.field( section.A, SLICE.clawTop + f.params.gap / 2, 0, b );
							state.field = Math.abs( b[ 0 ] );
							state.flux = clawFlux( section, section.A );

						}

					} else state.shown = Math.min( 1, state.shown + dt * 3 );
					f.invalidate();

				},
				draw( f, ctx ) {

					const g = f.params.gap, ring = f.params.ring === 0, size = labelSize( 15 ), top = 3.4 * size, bottom = 1.2 * size;
					// the slice from a little below the claws up to the shell, scaled to fit, with the radius upwards
					const lo = SLICE.clawBottom - 1, hi = SLICE.clawTop + 3 + thick + SON.wall, scale = Math.min( ( f.width - 24 ) / ( 2 * half ), ( f.height - top - bottom ) / ( hi - lo ) );
					const cx = f.width / 2, cy = top + ( f.height - top - bottom ) / 2 + ( hi + lo ) / 2 * scale;
					const X = ( along ) => cx + along * scale, Y = ( radial ) => cy - radial * scale;
					const m0 = SLICE.clawTop + g, m1 = m0 + thick;
					ctx.save();
					ctx.beginPath();
					ctx.rect( X( - half ), Y( hi ), 2 * half * scale, ( hi - lo ) * scale );
					ctx.clip();
					const block = ( a0, a1, r0, r1, color ) => {

						ctx.fillStyle = color;
						ctx.fillRect( X( a0 ), Y( r1 ), ( a1 - a0 ) * scale, ( r1 - r0 ) * scale );
						ctx.strokeStyle = withAlpha( P.ink, 0.55 );
						ctx.lineWidth = 1;
						ctx.strokeRect( X( a0 ) + 0.5, Y( r1 ) + 0.5, ( a1 - a0 ) * scale - 1, ( r1 - r0 ) * scale - 1 );

					};

					block( - half - 1, half + 1, lo - 1, SLICE.clawBottom, withAlpha( SOUTH, 0.35 ) );
					for ( let k = - 2; k <= 2; k ++ ) {

						block( k * PITCH - SLICE.claw / 2, k * PITCH + SLICE.claw / 2, SLICE.clawBottom - 0.02, SLICE.clawTop, withAlpha( k % 2 === 0 ? P.c0 : P.c2, 0.55 ) );
						block( k * PITCH - PITCH / 2 + SON.magnet.gap / 2, k * PITCH + PITCH / 2 - SON.magnet.gap / 2, m0, m1, withAlpha( k % 2 === 0 ? P.c5 : SOUTH, 0.5 ) );

					}

					if ( ring ) block( - half - 1, half + 1, m1, m1 + SON.ring, withAlpha( RING, 0.7 ) );
					block( - half - 1, half + 1, m1 + ( ring ? SON.ring : 0 ), m1 + SON.wall, withAlpha( '#D9DADC', 0.6 ) );

					// the field lines, once the slice has been worked out
					if ( state.ready ) {

						ctx.strokeStyle = P.c3;
						ctx.lineWidth = 1.3;
						for ( let i = 0; i < state.count; i ++ ) {

							const o = i * 5;
							ctx.globalAlpha = pieces[ o + 4 ] * state.shown;
							ctx.beginPath();
							ctx.moveTo( X( pieces[ o + 1 ] ), Y( pieces[ o ] ) );
							ctx.lineTo( X( pieces[ o + 3 ] ), Y( pieces[ o + 2 ] ) );
							ctx.stroke();

						}

						ctx.globalAlpha = 1;

					}

					ctx.restore();
					const lsize = labelSize( 16 );
					for ( let k = - 1; k <= 1; k ++ ) write( ctx, k % 2 === 0 ? 'N' : 'S', X( k * PITCH ), Y( ( m0 + m1 ) / 2 ), k % 2 === 0 ? P.c5 : P.text, lsize );
					write( ctx, 'claw', X( - PITCH ), Y( ( SLICE.clawTop + SLICE.clawBottom ) / 2 ), P.text, labelSize( 13 ) );
					write( ctx, 'claw', X( PITCH ), Y( ( SLICE.clawTop + SLICE.clawBottom ) / 2 ), P.text, labelSize( 13 ) );
					if ( ring ) write( ctx, 'steel ring', X( - PITCH / 2 ), Y( m1 + SON.ring / 2 ), P.text, labelSize( 12 ) );
					// the gap, dimensioned at the right
					const gx = X( half - 0.25 );
					line( ctx, gx - 6, Y( SLICE.clawTop ), gx + 6, Y( SLICE.clawTop ), P.c4, 1.5 );
					line( ctx, gx - 6, Y( m0 ), gx + 6, Y( m0 ), P.c4, 1.5 );
					line( ctx, gx, Y( SLICE.clawTop ), gx, Y( m0 ), P.c4, 1.5 );
					write( ctx, gapReading( g ), gx - 10, ( Y( SLICE.clawTop ) + Y( m0 ) ) / 2, P.c4, labelSize( 14 ), 'right' );
					if ( ! state.ready ) {

						note( ctx, 0, 'working out the field', P.muted );
						return;

					}

					note( ctx, 0, fieldReading( state.field ), P.c3, state.shown );
					note( ctx, 1, voltReading( 0.095 * TAU * frequency( 15 ) * state.flux / Math.max( 1e-9, state.reference ) ), P.text, state.shown );

				}
			} );
			fig.slider( gapEl, 'gap', { label: 'Air gap', map: ( t ) => 0.2 + t * 2.8, unmap: ( v ) => ( v - 0.2 ) / 2.8, color: P.c4, format: ( t ) => `${ ( 0.2 + t * 2.8 ).toFixed( 2 ) } millimetres` } );
			fig.segmented( ringEl, 'ring', [ 'On the steel ring', 'Without the ring' ], { label: 'What the magnets sit on' } );
			return fig;

		}
	},
	{
		id: 'ind-detent',
		title: 'Notches felt by hand',
		text: 'Turn the hub slowly by hand and it does not run smoothly but clicks from one rest to the next, 26 of them in a turn, because every <span class="naz-c5">magnet</span> pulls itself over the nearest claw and all of them come over claws at once every 13.8 degrees, and here your <span class="naz-c4">hand</span> is a soft spring dragging the hub against that pull, whose shape is assumed to be a sine and whose size has not been published, so the curve below has no scale.',
		controls: [ 'slider', 'segmented' ],
		build( container, handEl, holdEl ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 0.38, 0 ] } ), hub = new Group(), pivot = new Group(), spin = new Group(), magnets = new Group();
			const m = generatorParts( P );
			hub.position.y = R0;
			pivot.position.y = - R0;
			magnets.position.y = R0;
			s.root.add( hub );
			// solid discs here, so that the cut shows them
			m.leftDisc = part( discGeometry( - 1, 0.6 ), P.c0 );
			m.rightDisc = part( discGeometry( 1, 0.6 ), P.c2 );
			hub.add( m.left, m.right, m.leftDisc, m.rightDisc, m.core, m.coil, m.cheeks, m.tube, pivot );
			pivot.add( spin );
			spin.add( magnets );
			magnets.add( m.north, m.south, m.ring );
			for ( const mesh of Object.values( m ) ) new Rollable( mesh ).set( 1 / R0 );
			const keep = keeper( s.root, new Vector3() ); // measured before the section adds its cut faces
			const section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ) } );
			section.add( m.leftDisc, { angle: 45, spacing: 0.7 } ).add( m.rightDisc, { angle: - 45, spacing: 0.7 } ).add( m.cheeks, { angle: 45, spacing: 0.5 } );
			section.add( m.left, { angle: 45, spacing: 0.7 } ).add( m.right, { angle: - 45, spacing: 0.7 } ).add( m.core, { angle: 45, spacing: 0.6 } ).add( m.coil, { angle: - 45, spacing: 0.5 } ).add( m.tube, { angle: 45, spacing: 0.4 } );
			section.add( m.north, { angle: 45, spacing: 0.6 } ).add( m.south, { angle: 45, spacing: 0.6 } ).add( m.ring, { angle: - 45, spacing: 0.4 } );

			// the hub on the hand's spring against the pull of the magnets, in units of the hub's own inertia
			const STEP = TAU / SON.poles, pull = ( TAU * 6 ) ** 2 / SON.poles, spring = 0.3 * ( TAU * 6 ) ** 2;
			const state = { a: 0.3 * STEP, v: 0 }, at = new Projection(), view = { width: 1, height: 1 }, box = { x: 0, y: 0, w: 0, h: 0 }, graph = {};
			const turned = reading( 'hub turned  {0}°', 1 ), rest = reading( 'nearest rest  {0}°', 1 ), curve = new Float32Array( 400 );
			const fig = new Figure( container, {
				aspect: shape( 1.15 ),
				animated: true,
				fixedStep: 1 / 600,
				control: s.control,
				label: 'The hub cut through its middle, its ring of magnets turned by hand past the claws and stopping where each magnet lies over a claw',
				params: { hand: 1.3 * STEP, hold: 0 },
				step( f, h ) {

					const k = f.params.hold === 0 ? spring : 0, damping = 2 * 0.22 * Math.sqrt( SON.poles * pull + k );
					const torque = - pull * Math.sin( SON.poles * state.a ) + k * ( f.params.hand - state.a ) - damping * state.v;
					state.v += torque * h;
					state.a += state.v * h;

				},
				draw( f, ctx ) {

					spin.rotation.z = - state.a;
					split( f, 0.66, view, box );
					s.frame( view, keep( view, 39 ), null );
					section.update();
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					at.set( view, s.root, s.camera );

					// a mark on the ring, and the hand's mark it is pulled towards
					const r0 = SON.magnet.outer + SON.ring + 0.6, r1 = r0 + 3.2, hand = f.params.hand, held = f.params.hold === 0;
					const ax = ( a, r ) => at.x( r * Math.sin( a ), r * Math.cos( a ), 0 ), ay = ( a, r ) => at.y( r * Math.sin( a ), r * Math.cos( a ), 0 );
					line( ctx, ax( state.a, r0 ), ay( state.a, r0 ), ax( state.a, r1 ), ay( state.a, r1 ), P.ink, 2.5 );
					if ( held ) {

						line( ctx, ax( state.a, r1 ), ay( state.a, r1 ), ax( hand, r1 + 1.2 ), ay( hand, r1 + 1.2 ), withAlpha( P.c4, 0.7 ), 1.5, [ 3, 3 ] );
						circle( ctx, ax( hand, r1 + 1.2 ), ay( hand, r1 + 1.2 ), 5, P.c4 );

					}

					// the stored energy of the magnets' pull against the angle, with the hub on it
					const graphTop = box.y + labelSize( 14 ) * 1.5;
					graph.x = box.x;
					graph.w = box.w;
					graph.y = graphTop;
					graph.h = box.h - ( graphTop - box.y );
					const from = - 0.5 * STEP, to = 4.5 * STEP, X = ( a ) => graph.x + graph.w * ( a - from ) / ( to - from ), Y = ( u ) => graph.y + graph.h * ( 0.92 - 0.8 * u );
					for ( let i = 0; i < curve.length; i ++ ) curve[ i ] = ( 1 - Math.cos( SON.poles * ( from + ( to - from ) * i / ( curve.length - 1 ) ) ) ) / 2;
					label( ctx, 'pull of the magnets, as stored energy (size not published)', graph.x, graph.y - labelSize( 14 ) * 0.45, { color: P.c5, size: labelSize( 14 ), align: 'left', halo: 0 } );
					ctx.save();
					ctx.beginPath();
					for ( let i = 0; i < curve.length; i ++ ) {

						const px = graph.x + graph.w * i / ( curve.length - 1 ), py = Y( curve[ i ] );
						i === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

					}

					ctx.strokeStyle = P.c5;
					ctx.lineWidth = 2;
					ctx.stroke();
					ctx.restore();
					for ( let k = 0; k <= 4; k ++ ) line( ctx, X( k * STEP ), graph.y + graph.h * 0.92, X( k * STEP ), graph.y + graph.h * 0.98, withAlpha( P.ink, 0.4 ), 1 );
					const a = Math.max( from, Math.min( to, state.a ) );
					if ( held ) line( ctx, X( hand ), graph.y, X( hand ), graph.y + graph.h, withAlpha( P.c4, 0.8 ), 1.5, [ 3, 3 ] );
					circle( ctx, X( a ), Y( ( 1 - Math.cos( SON.poles * a ) ) / 2 ) - 5, 5, P.ink );
					const near = Math.round( state.a / STEP ) * STEP;
					note( ctx, 0, turned( state.a * 180 / Math.PI ), P.text );
					note( ctx, 1, rest( near * 180 / Math.PI ), P.muted );

				}
			} );
			fig.slider( handEl, 'hand', { label: 'Where your hand turns the hub to', map: ( t ) => t * 4 * STEP, unmap: ( v ) => v / ( 4 * STEP ), color: P.c4, format: ( t ) => `${ ( t * 4 * 360 / SON.poles ).toFixed( 1 ) } degrees` } );
			fig.segmented( holdEl, 'hold', [ 'Holding the hub', 'Let go' ], { label: 'Your hand' } );
			return fig;

		}
	}
];
