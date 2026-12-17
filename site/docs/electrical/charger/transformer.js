// The transformer: a coil whose current makes a magnetic field, two coils on one core passing a mains sine from one to
// the other, why switching tens of thousands of times a second lets the core be small, and the charger's own transformer
// cut open. Every length is in millimetres; what the transformer's maker publishes is used as it is, and the inside of
// the part, which it does not publish, is drawn as an assumption that the text names.
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, Projection, Section, arrow, circle, circuit, coil, faded, label, labelSize, lettering, line, palette, parts, reading, sculpt, shade, smoothstep, write } from 'naz.js/explain';
import { Circuit, Currents, traceFieldLine, seedLine } from 'naz.js/explain/sim';
import { stage, part } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { Scope, axes, scopeTrace, sourceSymbol, lampSymbol, diagramWire, mapPoints, roundedPolygon } from './mains.js';

const TAU = Math.PI * 2;
const COPPER = '#C8794A', FERRITE = '#47484B', BOBBIN = '#2B2B2D', TAPE = '#E3C95A', LEAD = '#C9A15A', TIN = '#D6D7D9';

/** What the transformer's maker publishes. */
export const T1 = {
	inductance: 560e-6, // primary, H, exact
	primaryToSecondary: 13.66, primaryToBias: 3.9, // turns ratios, exact
	resistance: [ 1.0, 0.385, 0.025 ], // primary, bias and the most for the secondary, ohms, exact
	peak: 0.773 / 0.935, // the largest primary current, the controller's 773 mV across the 0.935 ohm sense resistor, A, derived
	length: 15.24, width: 14.73, height: 14.73 // the most each may be, mm, exact
};

/** The energy T1 stores in each cycle at its largest current, ½ L I², J; derived. */
T1.energy = 0.5 * T1.inductance * T1.peak * T1.peak;

/**
 * The inside of T1, which its maker does not publish, as assumed here: one set of whole numbers of turns that gives both
 * published ratios, 82 / 6 = 13.67 and 82 / 21 = 3.90, wire sizes that with these turns give the published winding
 * resistances, a ferrite core of the E shape that fits the published outline, and the air gap that 82 turns on that
 * core need for the published 560 microhenries.
 */
export const INSIDE = {
	turns: [ 82, 21, 6 ],
	axis: 7.7, // height of the middle of the centre leg above the board
	leg: [ 2.0, 2.3 ], // half the height and half the depth of the centre leg
	tube: [ 2.6, 2.9 ], // half the height and depth of the outside of the bobbin's tube
	gap: 0 // filled in below, mm
};

// the gap that gives 560 µH: L = µ0 N² A / g
INSIDE.gap = 1.25663706e-6 * 82 * 82 * ( 4 * INSIDE.leg[ 0 ] * INSIDE.leg[ 1 ] * 1e-6 ) / T1.inductance * 1e3;

// --- building blocks ---------------------------------------------------------------------------------------------------------

/**
 * A closed loop of round wire around a path that closes on itself and lies in a plane, as one solid without ends, so that a
 * section can cut it.
 *
 * @param {Array<Array<number>>} path - Points of the loop, not repeating the first.
 * @param {Array<number>} across - The unit normal of the loop's plane.
 * @param {number} r - Radius of the wire.
 * @param {number} [sides=8]
 * @param {Array<number>} [out] - Positions are appended to this list.
 * @param {Array<number>} [normals]
 * @param {Array<number>} [index]
 */
function wireLoop( path, across, r, sides = 8, out = [], normals = [], index = [] ) {

	const n = path.length, base = out.length / 3;
	for ( let i = 0; i < n; i ++ ) {

		const a = path[ ( i + n - 1 ) % n ], b = path[ ( i + 1 ) % n ];
		let tx = b[ 0 ] - a[ 0 ], ty = b[ 1 ] - a[ 1 ], tz = b[ 2 ] - a[ 2 ];
		const l = Math.hypot( tx, ty, tz );
		tx /= l;
		ty /= l;
		tz /= l;
		// the outward direction in the loop's plane
		const ox = ty * across[ 2 ] - tz * across[ 1 ], oy = tz * across[ 0 ] - tx * across[ 2 ], oz = tx * across[ 1 ] - ty * across[ 0 ];
		for ( let j = 0; j < sides; j ++ ) {

			const t = j / sides * TAU, c = Math.cos( t ), s = Math.sin( t );
			const nx = ox * c + across[ 0 ] * s, ny = oy * c + across[ 1 ] * s, nz = oz * c + across[ 2 ] * s;
			out.push( path[ i ][ 0 ] + nx * r, path[ i ][ 1 ] + ny * r, path[ i ][ 2 ] + nz * r );
			normals.push( nx, ny, nz );

		}

	}

	for ( let i = 0; i < n; i ++ ) for ( let j = 0; j < sides; j ++ ) {

		const k = ( i + 1 ) % n, a = base + i * sides + j, b = base + i * sides + ( j + 1 ) % sides, c = base + k * sides + j, d = base + k * sides + ( j + 1 ) % sides;
		index.push( a, c, b, b, c, d );

	}

}

/**
 * Points round a rectangle with rounded corners in the YZ plane, at a given x, anticlockwise seen from +X.
 *
 * @param {number} x
 * @param {number} y - Middle.
 * @param {number} a - Half the height.
 * @param {number} b - Half the depth.
 * @param {number} r - Corner radius.
 * @param {number} [per=6] - Points on each corner.
 * @return {Array<Array<number>>}
 */
function roundedLoop( x, y, a, b, r, per = 6 ) {

	const out = [];
	for ( const [ cy, cz, a0 ] of [[ a - r, b - r, 0 ], [ a - r, - b + r, 90 ], [ - a + r, - b + r, 180 ], [ - a + r, b - r, 270 ]] ) {

		for ( let i = 0; i <= per; i ++ ) {

			const t = ( a0 + 90 * i / per ) * Math.PI / 180;
			out.push( [ x, y + cy + r * Math.cos( t ), cz - r * Math.sin( t ) ] );

		}

	}

	return out;

}

/** A geometry from lists of positions, normals and an index, as the outline pass expects. */
function soup( position, normal, index ) {

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( position, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( normal, 3 ) );
	g.setIndex( index );
	g.userData.creased = true;
	return g;

}

/**
 * The turns of one winding as closed rings round the bobbin, in layers from the inside out.
 *
 * @param {Array<Array<number>>} layers - [ turns, wire diameter, distance of the wire's middle out from the bobbin, half the width it is spread over ] of each layer.
 * @return {BufferGeometry}
 */
function winding( layers ) {

	const position = [], normal = [], index = [], [ a, b ] = INSIDE.tube;
	for ( const [ turns, d, out, spread ] of layers ) {

		for ( let i = 0; i < turns; i ++ ) {

			const x = turns === 1 ? 0 : - spread + 2 * spread * i / ( turns - 1 );
			wireLoop( roundedLoop( x, INSIDE.axis, a + out, b + out, 0.8 + out ), [ 1, 0, 0 ], d / 2, d > 0.5 ? 12 : 7, position, normal, index );

		}

	}

	return soup( position, normal, index );

}

/**
 * A band round the bobbin from one distance out to another and along X, as a solid: the tube of the bobbin or a layer of tape.
 *
 * @param {number} from - Distance out from the outside of the bobbin's tube at which it starts; negative for the tube itself.
 * @param {number} to
 * @param {number} half - Half its length along X.
 * @return {BufferGeometry}
 */
function band( from, to, half ) {

	const [ a, b ] = INSIDE.tube, s = roundedPolygon( rounded( a + to, b + to ), 0.8 + to );
	s.holes.push( holePath( rounded( a + from, b + from ), Math.max( 0.15, 0.8 + from ) ) );
	// the shape is drawn with z across and y up, extruded along X
	return parts.extrude( s, 2 * half, { curveSegments: 8 } ).rotateY( Math.PI / 2 ).translate( 0, INSIDE.axis, 0 );

}

/** The corners of a rectangle centred on the origin. */
const rounded = ( a, b ) => [[ - b, - a ], [ b, - a ], [ b, a ], [ - b, a ]];

/** A rounded rectangle as a hole in a shape, its corners taken the other way round. */
const holePath = ( corners, r ) => roundedPolygon( corners.slice().reverse(), r );

/** Printing in a flat colour on a surface facing +Y. */
const printed = ( geometry, color ) => new Mesh( geometry, new HeadlightMaterial( { color, strength: 0, cap: 'none' } ) );

/**
 * The charger's transformer, T1, standing on the board at y = 0 with its bobbin's axis along X. Its outline, its ten pins
 * in two rows 8.51 mm apart at a pitch of 2.50 mm, its flying secondary leads and its marking are the maker's; its core,
 * bobbin and windings are assumed, as `INSIDE` describes.
 *
 * @return {Object} The root and each of its parts.
 */
export function transformerT1() {

	const root = new Group(), y = INSIDE.axis, [ ha, hb ] = INSIDE.leg, g2 = INSIDE.gap / 2;

	// the core: two E halves, their outer legs above and below the winding, the centre leg cut short by the gap
	const E = [[ 0, 0.9 ], [ 7.5, 0.9 ], [ 7.5, 14.5 ], [ 0, 14.5 ], [ 0, 12.7 ], [ 5.5, 12.7 ], [ 5.5, y + ha ], [ g2, y + ha ], [ g2, y - ha ], [ 5.5, y - ha ], [ 5.5, 2.7 ], [ 0, 2.7 ]];
	const half = ( sign ) => parts.extrude( roundedPolygon( sign > 0 ? E : E.map( ( [ px, py ] ) => [ - px, py ] ).reverse(), 0.12 ), 2 * hb, { curveSegments: 3 } );
	const core = new Group(), coreA = part( half( 1 ), FERRITE ), coreB = part( half( - 1 ), FERRITE );
	core.add( coreA, coreB );

	// the bobbin: a tube round the centre leg, a flange at each end and rails along the front and back that hold the pins
	const tube = part( band( - 0.5, 0, 4.9 ), BOBBIN );
	const flangeShape = roundedPolygon( [[ - 6.4, 0.6 ], [ - 2.45, 0.6 ], [ - 2.45, 2.75 ], [ 2.45, 2.75 ], [ 2.45, 0.6 ], [ 6.4, 0.6 ], [ 6.4, 12.6 ], [ - 6.4, 12.6 ]], 0.3 );
	flangeShape.holes.push( holePath( [[ - hb - 0.1, y - ha - 0.1 ], [ hb + 0.1, y - ha - 0.1 ], [ hb + 0.1, y + ha + 0.1 ], [ - hb - 0.1, y + ha + 0.1 ]], 0.15 ) );
	const flange = ( x ) => parts.extrude( flangeShape, 0.6, { curveSegments: 3 } ).rotateY( Math.PI / 2 ).translate( x, 0, 0 );
	const rail = ( z ) => parts.extrude( roundedPolygon( [[ - 6, 0.6 ], [ 6, 0.6 ], [ 6, 2.4 ], [ - 6, 2.4 ]], 0.3 ), 2.4, { chamfer: 0.1 } ).translate( 0, 0, z );
	const bobbin = part( parts.assemble( [ flange( 5.2 ), flange( - 5.2 ), rail( 4.4 ), rail( - 4.4 ) ] ), BOBBIN );

	// the windings and the tape between them, from the inside out
	const P = palette(), threshold = { threshold: 80 };
	const primary = part( winding( [[ 41, 0.23, 0.115, 4.78 ], [ 41, 0.23, 0.345, 4.78 ]] ), P.c3, threshold );
	const bias = part( winding( [[ 21, 0.2, 0.62, 4.7 ]] ), P.c4, threshold );
	const secondary = part( winding( [[ 6, 0.8, 1.18, 4.0 ]] ), P.c2, threshold );
	const tapes = part( parts.assemble( [ band( 0.45, 0.53, 4.9 ), band( 0.71, 0.79, 4.9 ), band( 1.58, 1.72, 4.9 ) ] ), TAPE );

	// ten pins 0.51 mm square, their tips 3.3 mm below the board's surface
	const pinGeometry = [];
	for ( const z of [ - 4.255, 4.255 ] ) for ( let i = 0; i < 5; i ++ ) pinGeometry.push( parts.extrude( roundedPolygon( [[ - 0.255, - 0.255 ], [ 0.255, - 0.255 ], [ 0.255, 0.255 ], [ - 0.255, 0.255 ]], 0.05 ), 5.3, { chamfer: 0.06 } ).rotateX( Math.PI / 2 ).translate( - 5 + 2.5 * i, - 0.65, z ) );
	const pins = part( parts.assemble( pinGeometry ), TIN );

	// the secondary's two flying leads leave the outside of the winding at the back and go down to the board
	const leads = [];
	for ( const [ x0, reach ] of [[ - 3.2, - 10.5 ], [ - 1.6, - 12.6 ]] ) {

		const z = - INSIDE.tube[ 1 ] - 1.5, top = y + 1.2, out = - 7;
		const path = sculpt.smoothPath( [[ x0, top, z ], [ x0 - 0.4, top - 0.2, z - 1.4 ], [ - 6, top - 0.6, out ], [ reach + 1.6, top - 1.4, out ], [ reach, top - 4, out ], [ reach, 1.2, out ], [ reach, - 2.5, out ]], 8 );
		leads.push( sculpt.sweep( path, 0.55, { around: 12, startRound: true, endRound: true } ) );

	}

	const flying = part( parts.assemble( leads ), LEAD );

	// the part number printed on top, and the dot beside terminal 1
	const marks = printed( parts.assemble( [ lettering.ribbon( lettering.strokes( '7508111111', { size: 1.1, stretch: 0.95 } ), 0.15, { z: 0 } ), lettering.ribbon( [[ 6.3, 1.4, 6.3, 1.4 ]], 0.6, { z: 0 } ) ] ).rotateX( - Math.PI / 2 ).translate( 0, 14.52, 0 ), '#EDEDED' );

	root.add( core, tube, bobbin, primary, bias, secondary, tapes, pins, flying, marks );
	return { root, core, coreA, coreB, tube, bobbin, primary, bias, secondary, tapes, pins, flying, marks, centre: new Vector3( - 2.5, 5.8, - 0.5 ) };

}

// --- figures -------------------------------------------------------------------------------------------------------------------

const _o = new Float64Array( 3 );

export const figures = [
	{
		id: 'xfmr-coil',
		title: 'A current makes a field',
		text: 'A current in a coil of wire makes a <span class="naz-c3">magnetic field</span> that runs straight along its inside and loops round its outside back to the other end, here traced through the exact field of a coil of twelve turns cut in half to show its inside, and turning the <span class="naz-c1">current</span> round turns the field round, while doubling it doubles the field, which at the middle is the magnetic constant times the turns per metre times the current.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.32, 0 ], drag: false } ), R = 10, L = 40, TURNS = 12, WIRE = 0.8;
			// the coil, a helix of copper wire with straight leads, cut along its axis
			const helix = [];
			const steps = TURNS * 36;
			for ( let i = 0; i <= steps; i ++ ) {

				const u = i / steps, a = u * TURNS * TAU;
				helix.push( [ - L / 2 + L * u, R * Math.cos( a ), R * Math.sin( a ) ] );

			}

			helix.unshift( [ - L / 2, R + 12, 0 ], [ - L / 2, R + 4, 0 ] );
			helix.push( [ L / 2, R + 4, 0 ], [ L / 2, R + 12, 0 ] );
			const wire = part( sculpt.sweep( sculpt.smoothPath( helix, 2 ), WIRE, { around: 12, startRound: true, endRound: true } ), COPPER, { threshold: 70 } );
			s.root.add( wire );
			const section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
			section.add( wire, { spacing: 0.35, contrast: 0.12 } );

			// the field of the same coil, worked out exactly, and its lines in the plane of the cut
			const field = new Currents( 2 );
			field.solenoid( [ 0, 0, 0 ], [ 1, 0, 0 ], R * 1e-3, L * 1e-3, TURNS, 1 );
			const COUNT = 8, seeds = new Float64Array( 3 * COUNT ), buffer = new Float64Array( 3 * 4000 ), lines = [];
			seedLine( [ 0, - 0.9 * R * 1e-3, 0 ], [ 0, 0.9 * R * 1e-3, 0 ], COUNT, seeds );
			const trace = { step: 0.0004, bounds: [ - 0.075, - 0.06, - 1, 0.075, 0.06, 1 ], close: 0.0008 };
			for ( let k = 0; k < COUNT; k ++ ) {

				const pts = [];
				for ( const direction of [ 1, - 1 ] ) {

					const options = Object.assign( { direction }, trace ), n = traceFieldLine( field, seeds[ 3 * k ], seeds[ 3 * k + 1 ], 0, buffer, options );
					const part = [];
					for ( let i = 0; i < n; i ++ ) part.push( buffer[ 3 * i ] * 1e3, buffer[ 3 * i + 1 ] * 1e3 );
					if ( direction === 1 ) pts.push( ...part );
					else {

						// the backward half goes before the forward one, in the field's direction
						const back = [];
						for ( let i = n - 1; i >= 1; i -- ) back.push( part[ 2 * i ], part[ 2 * i + 1 ] );
						pts.unshift( ...back );

					}

					if ( options.stopped === 'closed' ) break;

				}

				const along = new Float32Array( pts.length / 2 );
				for ( let i = 1; i < along.length; i ++ ) along[ i ] = along[ i - 1 ] + Math.hypot( pts[ 2 * i ] - pts[ 2 * i - 2 ], pts[ 2 * i + 1 ] - pts[ 2 * i - 1 ] );
				lines.push( { pts: new Float32Array( pts ), along, px: new Float32Array( pts.length ) } );

			}

			// where the cut crosses the wire, above and below the axis
			const ends = [];
			for ( let m = 1; m < 2 * TURNS; m ++ ) ends.push( - L / 2 + L * m / ( 2 * TURNS ), m % 2 === 0 ? R : - R );
			const view = new Projection(), centre = new Vector3( 0, 0, 0 ), state = { phase: 0 };
			const bText = reading( '{0} mT at the middle', 3 ), iText = reading( '{0} A', 2 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.9 : 1.75,
				animated: true,
				label: 'A coil cut along its axis with the lines of its magnetic field drawn through and round it',
				params: { amps: 1 },
				update( f, dt ) {

					state.phase += dt * f.params.amps * 6;

				},
				draw( f, ctx ) {

					const I = f.params.amps, k = Math.abs( I ) / 2, size = labelSize( 15 );
					s.frame( f, Math.max( 38, 38 * 1.75 / ( f.width / f.height ) * 0.62 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					field.current[ 0 ] = I;
					field.field( 0, 0, 0, _o );
					const lineColor = faded( P.c3, 0.25 + 0.65 * k );
					for ( const l of lines ) {

						const n = l.pts.length / 2;
						for ( let i = 0; i < n; i ++ ) {

							l.px[ 2 * i ] = view.x( l.pts[ 2 * i ], l.pts[ 2 * i + 1 ], 0 );
							l.px[ 2 * i + 1 ] = view.y( l.pts[ 2 * i ], l.pts[ 2 * i + 1 ], 0 );

						}

						circuit.wire( ctx, l.px, lineColor, 1 + 1.6 * k );
						// arrowheads along each line, pointing the way the field points
						if ( k < 0.01 ) continue;
						const total = l.along[ n - 1 ], gap = 26, sign = Math.sign( I );
						let j = 1;
						for ( let d = ( ( state.phase % gap ) + gap ) % gap; d < total; d += gap ) {

							while ( j < n - 1 && l.along[ j ] < d ) j ++;
							const x0 = l.pts[ 2 * j - 2 ], y0 = l.pts[ 2 * j - 1 ], x1 = l.pts[ 2 * j ], y1 = l.pts[ 2 * j + 1 ];
							const ax = view.x( x0, y0, 0 ), ay = view.y( x0, y0, 0 ), bx = view.x( x1, y1, 0 ), by = view.y( x1, y1, 0 ), dl = Math.hypot( bx - ax, by - ay ) || 1;
							const hx = ( bx - ax ) / dl * sign, hy = ( by - ay ) / dl * sign, h = 4 + 5 * k;
							arrow( ctx, bx - hx * h, by - hy * h, bx + hx * h, by + hy * h, P.c3, { width: 0, headWidth: h * 1.5, headLength: h * 1.6 } );

						}

					}

					// the current through the cut wire: out of the page above the axis and into it below, or the other way round
					const r = Math.max( 2.5, view.scale * WIRE * 0.55 );
					for ( let i = 0; i < ends.length; i += 2 ) {

						const x = view.x( ends[ i ], ends[ i + 1 ], 0 ), y = view.y( ends[ i ], ends[ i + 1 ], 0 ), out = ( ends[ i + 1 ] > 0 ) === ( I > 0 );
						if ( k < 0.01 ) continue;
						if ( out ) circle( ctx, x, y, r * 0.38, P.ink );
						else {

							line( ctx, x - r * 0.55, y - r * 0.55, x + r * 0.55, y + r * 0.55, P.ink, 2 );
							line( ctx, x - r * 0.55, y + r * 0.55, x + r * 0.55, y - r * 0.55, P.ink, 2 );

						}

					}

					write( ctx, iText( I ), size * 0.8, size * 1.2, P.c1, size * 1.1, 'left' );
					write( ctx, bText( _o[ 0 ] * 1e3 ), size * 0.8, size * 2.6, P.c3, size, 'left' );
					write( ctx, 'current in', view.x( - L / 2, R + 12, 0 ) - size * 0.5, view.y( - L / 2, R + 12, 0 ), P.c1, size * 0.9, 'right' );

				}
			} );
			fig.slider( sliderEl, 'amps', {
				label: 'Current in the coil',
				map: ( t ) => Math.round( ( t * 4 - 2 ) * 20 ) / 20,
				unmap: ( a ) => ( a + 2 ) / 4,
				format: ( t ) => `${ ( Math.round( ( t * 4 - 2 ) * 20 ) / 20 ).toFixed( 2 ) } amperes`,
				color: P.c1
			} );
			return fig;

		}
	},
	{
		id: 'xfmr-couple',
		title: 'Two coils on one core',
		text: 'Wind a second coil on the same iron core and the changing field that the <span class="naz-c3">primary</span> drives round the core passes through every turn of the <span class="naz-c2">secondary</span> as well, so each turn of either coil sees the same voltage, which makes the secondary\'s voltage the primary\'s times the ratio of their turns, stepping 230 volts down when the secondary has fewer turns and up when it has more, as this example transformer, made up for the purpose with 1000 primary turns, a 20 henry primary, a coupling of 0.9999 and a 100 ohm load, shows on a live circuit model running fifty times slower than the mains.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), SLOW = 50, N1 = 1000, L1 = 20, K = 0.9999, LOAD = 100, c = new Circuit( { nodes: 8, elements: 8 } ), scope = new Scope( 2, 400, 0.04 );
			const el = { src: 0, l1: 0, l2: 0, load: 0, n1: 0, s: 0, ratio: 0.1 };
			const state = { sq1: 0, sq2: 0, q1: 0, t: 0, v1: 0, v2: 0, i1: 0, i2: 0, flux: 0 };
			function rebuild( n2 ) {

				c.clear();
				const a = c.node(), b = c.node(), s2 = c.node();
				el.src = c.voltageSource( a, 0, { amplitude: 230 * Math.SQRT2, frequency: 50, phase: Math.PI / 2 } );
				c.resistor( a, b, 0.2 );
				el.l1 = c.inductor( b, 0, L1 );
				el.l2 = c.inductor( s2, 0, L1 * ( n2 / N1 ) ** 2 );
				c.couple( el.l1, el.l2, K );
				el.load = c.resistor( s2, 0, LOAD );
				el.n1 = b;
				el.s = s2;
				el.ratio = n2 / N1;
				scope.reset();
				state.sq1 = state.sq2 = state.q1 = state.t = 0;

			}

			rebuild( 100 );
			const prim = diagramWire( [ 0.27, 0.22, 0.06, 0.22, 0.06, 0.78, 0.27, 0.78 ] ), sec = diagramWire( [ 0.73, 0.22, 0.94, 0.22, 0.94, 0.78, 0.73, 0.78 ] );
			const dia = { x: 0, y: 0, w: 0, h: 0 }, b1 = { x: 0, y: 0, w: 0, h: 0 }, b2 = { x: 0, y: 0, w: 0, h: 0 }, x = ( u ) => dia.x + u * dia.w, y = ( v ) => dia.y + v * dia.h;
			const primaryDots = { gap: 18, radius: 2.8 };
			const across = [[ 0, '0' ], [ 0.01, '10' ], [ 0.02, '20' ], [ 0.03, '30' ], [ 0.04, '40' ]], up1 = [[ - 400, '−400' ], [ 0, '0' ], [ 400, '400' ]], up2 = [[ - 1, '' ], [ 0, '0' ], [ 1, '' ]];
			const v2Text = reading( '{0}', 0 ), rmsText = reading( 'primary {0} V rms, {1} A', 0, 3 ), rms2Text = reading( 'secondary {0} V rms, {1} A', 1, 3 ), turnsText = reading( '{0} turns', 0 ), ratioText = reading( '230 × {0} / 1000 = {1} V', 0, 1 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.75,
				animated: true,
				fixedStep: 1 / 600,
				label: 'Two coils on a square core, the primary fed from the mains and the secondary driving a load, with both voltages traced against time',
				params: { turns: 100 },
				onParam( f, key, value ) {

					rebuild( value );

				},
				step( f, h ) {

					const dt = h / SLOW;
					c.step( dt );
					const v1 = c.voltage[ el.n1 ], v2 = c.voltage[ el.s ];
					scope.write( dt, v1, v2 );
					state.sq1 += v1 * v1 * dt;
					state.sq2 += v2 * v2 * dt;
					state.q1 += c.current[ el.l1 ] ** 2 * dt;
					state.t += dt;
					if ( state.t >= 0.02 ) {

						state.v1 = Math.sqrt( state.sq1 / state.t );
						state.v2 = Math.sqrt( state.sq2 / state.t );
						state.i1 = Math.sqrt( state.q1 / state.t );
						state.i2 = state.v2 / LOAD;
						state.sq1 = state.sq2 = state.q1 = state.t = 0;

					}

					// the flux follows the ampere-turns of both coils together
					state.flux = ( c.current[ el.l1 ] + el.ratio * c.current[ el.l2 ] ) / ( 230 * Math.SQRT2 / ( TAU * 50 * L1 ) );
					prim.phase -= c.current[ el.src ] * h * 2400;
					sec.phase -= c.current[ el.l2 ] * h * 240;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), n2 = f.params.turns;
					dia.x = 0;
					dia.y = wide ? f.height * 0.1 : size;
					dia.w = wide ? f.width * 0.44 : f.width;
					dia.h = wide ? f.height * 0.72 : f.height * 0.4;
					const limb = Math.min( dia.w, dia.h ) * 0.09;

					// the core, tinted by the flux in it, with arrows round it showing which way the flux points
					const cx0 = x( 0.3 ), cx1 = x( 0.7 ), cy0 = y( 0.12 ), cy1 = y( 0.88 ), flux = Math.max( - 1.2, Math.min( 1.2, state.flux ) );
					ctx.fillStyle = '#9C9EA2';
					ctx.fillRect( cx0 - limb, cy0, cx1 - cx0 + 2 * limb, cy1 - cy0 );
					ctx.fillStyle = faded( P.c4, 0.5 );
					ctx.globalAlpha = Math.min( 1, Math.abs( flux ) ) * 0.8;
					ctx.fillRect( cx0 - limb, cy0, cx1 - cx0 + 2 * limb, cy1 - cy0 );
					ctx.globalAlpha = 1;
					ctx.fillStyle = P.paper;
					ctx.fillRect( cx0 + limb, cy0 + 2 * limb, cx1 - cx0 - 2 * limb, cy1 - cy0 - 4 * limb );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 1.5;
					ctx.strokeRect( cx0 - limb, cy0, cx1 - cx0 + 2 * limb, cy1 - cy0 );
					ctx.strokeRect( cx0 + limb, cy0 + 2 * limb, cx1 - cx0 - 2 * limb, cy1 - cy0 - 4 * limb );
					const hk = limb * 0.75 * Math.min( 1, Math.abs( flux ) ), dir = Math.sign( flux ), my = ( cy0 + cy1 ) / 2, mx = ( cx0 + cx1 ) / 2;
					if ( hk > 1 ) {

						// round the core: up the left limb, along the top, down the right and back along the bottom
						arrow( ctx, mx - dir * hk, cy0 + limb, mx + dir * hk, cy0 + limb, shade( P.c4, 0.75 ), { width: 0, headWidth: hk * 1.6, headLength: hk * 1.4 } );
						arrow( ctx, mx + dir * hk, cy1 - limb, mx - dir * hk, cy1 - limb, shade( P.c4, 0.75 ), { width: 0, headWidth: hk * 1.6, headLength: hk * 1.4 } );

					}

					// the windings and what they feed
					mapPoints( prim.unit, dia, prim.px );
					mapPoints( sec.unit, dia, sec.px );
					circuit.wire( ctx, prim.px, P.ink, 2.5 );
					circuit.wire( ctx, sec.px, P.ink, 2.5 );
					circuit.charge( ctx, prim.px, prim.phase, P.c3, primaryDots );
					circuit.charge( ctx, sec.px, sec.phase, P.c2, primaryDots );
					// one drawn turn for every hundred
					const drawn = Math.max( 1, Math.min( 20, Math.round( n2 / 100 ) ) ), pitch = ( y( 0.78 ) - y( 0.22 ) ) / 10, span = Math.min( y( 0.9 ) - y( 0.1 ), pitch * ( drawn + 0.6 ) ) / 2;
					coil( ctx, cx0, y( 0.22 ), cx0, y( 0.78 ), { turns: 10, radius: limb * 1.5, wire: 3, lead: 4, color: P.c3 } );
					line( ctx, cx1, y( 0.22 ), cx1, my - span, P.ink, 2.5 );
					line( ctx, cx1, y( 0.78 ), cx1, my + span, P.ink, 2.5 );
					coil( ctx, cx1, my - span, cx1, my + span, { turns: drawn, radius: limb * 1.5, wire: 3, lead: Math.min( 4, span * 0.2 ), color: P.c2 } );
					const ss = Math.min( dia.w, dia.h ) * 0.07;
					sourceSymbol( ctx, x( 0.06 ), y( 0.5 ), ss, P.c3 );
					lampSymbol( ctx, x( 0.94 ), y( 0.5 ), ss, P.c0, Math.min( 1, state.v2 * state.v2 / LOAD / 60 ) );
					write( ctx, '1000 turns', cx0, y( 0.97 ), P.c3, size * 0.9 );
					write( ctx, turnsText( n2 ), cx1, y( 0.97 ), P.c2, size * 0.9 );
					write( ctx, 'mains', x( 0.06 ), y( 0.5 ) - ss - size * 0.8, P.c3, size * 0.85 );
					write( ctx, 'load', x( 0.94 ), y( 0.5 ) - ss - size * 0.8, P.muted, size * 0.85 );
					write( ctx, 'flux', mx, my, shade( P.c4, 0.8 ), size * 0.9 );

					// both voltages against time
					const left = ( wide ? dia.w : 0 ) + size * 3.6, top = ( wide ? 0 : dia.y + dia.h + size * 2.6 ) + size * 2.2, room = f.height - top - size * ( wide ? 3.4 : 5.2 );
					b1.x = b2.x = left;
					b1.w = b2.w = f.width - left - size * 1.2;
					b1.y = top;
					b1.h = b2.h = ( room - size * 2.6 ) / 2;
					b2.y = top + b1.h + size * 2.6;
					const vpk = 230 * Math.SQRT2 * el.ratio, tick = vpk > 400 ? 200 : vpk > 100 ? 100 : vpk > 40 ? 20 : vpk > 10 ? 5 : 2, lim = Math.ceil( vpk * 1.12 / tick ) * tick;
					up2[ 0 ][ 0 ] = - lim;
					up2[ 2 ][ 0 ] = lim;
					up2[ 0 ][ 1 ] = '−' + v2Text( lim );
					up2[ 2 ][ 1 ] = v2Text( lim );
					axes( ctx, b1, { across, up: up1, x: [ 0, 0.04 ], y: [ - 450, 450 ], xName: '', yName: 'primary, volts', zero: 0 } );
					scopeTrace( ctx, scope, 0, b1, - 450, 450, P.c3, 2.4 );
					axes( ctx, b2, { across, up: up2, x: [ 0, 0.04 ], y: [ - lim, lim ], xName: 'milliseconds, slowed down fifty times', yName: 'secondary, volts', zero: 0 } );
					scopeTrace( ctx, scope, 1, b2, - lim, lim, P.c2, 2.4 );
					write( ctx, rmsText( state.v1, state.i1 ), b1.x + b1.w - 4, b1.y - size * 0.9, P.c3, size * 0.85, 'right' );
					write( ctx, rms2Text( state.v2, state.i2 ), b2.x + b2.w - 4, b2.y - size * 0.9, P.c2, size * 0.85, 'right' );
					write( ctx, ratioText( n2, 230 * n2 / N1 ), mx, y( 0.97 ) + size * 1.4, P.muted, size * 0.85 );

				}
			} );
			fig.slider( sliderEl, 'turns', {
				label: 'Turns on the secondary',
				map: ( t ) => Math.round( 50 * Math.pow( 40, t ) / 10 ) * 10 || 50,
				unmap: ( n ) => Math.log( n / 50 ) / Math.log( 40 ),
				format: ( t ) => `${ Math.round( 50 * Math.pow( 40, t ) / 10 ) * 10 || 50 } turns`,
				color: P.c2
			} );
			return fig;

		}
	},
	{
		id: 'xfmr-shrink',
		title: 'Why a fast transformer is small',
		text: 'A flyback transformer like the charger\'s stores the energy of each cycle in its core and hands it on, so passing ten watts takes ten joules a second divided among the cycles, and T1, which stores at most ' + ( T1.energy * 1e6 ).toFixed( 0 ) + ' microjoules when its primary current peaks at the controller\'s limit of 0.83 amperes, must cycle at least ' + ( 10 / T1.energy / 1000 ).toFixed( 0 ) + ' thousand times a second, while at the 50 hertz of the mains each cycle would carry 200 millijoules, and if every cubic millimetre of core held the same energy as T1\'s does, the <span class="naz-c1">core needed</span> would grow in volume with the energy per cycle, here drawn as T1 scaled up beside the real <span class="naz-c3">T1</span>.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.28, - 0.5, 0 ], drag: false } ), small = transformerT1(), big = transformerT1();
			s.root.add( small.root, big.root );
			const F0 = 10 / T1.energy, centre = new Vector3(), at = { x: 0, y: 0, w: 0, h: 0 }, view = new Projection();
			const hzText = reading( '{0} Hz', 0 ), khzText = reading( '{0} kHz', 1 ), uText = reading( '{0} µJ per cycle', 0 ), mText = reading( '{0} mJ per cycle', 1 ), sizeText = reading( 'about {0} mm', 0 ), timesText = reading( '{0} times the volume', 0 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.9 : 1.75,
				label: 'The charger\'s transformer beside a copy scaled to the size a slower transformer would need to pass the same power',
				params: { hz: 50 },
				draw( f, ctx ) {

					const hz = f.params.hz, k = Math.cbrt( F0 / hz ), E = 10 / hz, size = labelSize( 15 );
					big.root.scale.setScalar( k );
					// each model reaches from its flying leads 13.2 mm to the left to its core 7.6 mm to the right
					const gap = 4 + 1.5 * k, w = 20.8 + gap + 20.8 * k;
					small.root.position.set( - w / 2 + 13.2, 0, 0 );
					big.root.position.set( w / 2 - 7.6 * k, 0, 0 );
					centre.set( 0, 6 * k + 1, 0 );
					const aspect = f.width / f.height, half = Math.max( 11.6 * k + 8, ( w * 0.56 + 4 ) / aspect );
					s.frame( f, half, centre );
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					at.x = view.x( small.root.position.x, 16.5, 0 );
					at.y = view.y( small.root.position.x, 16.5, 0 );
					write( ctx, 'T1, 15 mm', at.x, at.y - size * 1.8, P.c3, size );
					write( ctx, khzText( F0 / 1000 ), at.x, at.y - size * 0.6, P.c3, size * 0.9 );
					const bx = view.x( big.root.position.x, 16.5 * k, 0 ), by = Math.max( size * 2.2, view.y( big.root.position.x, 16.5 * k, 0 ) );
					write( ctx, sizeText( 15 * k ), bx, by - size * 1.8, P.c1, size );
					write( ctx, hz < 1000 ? hzText( hz ) : khzText( hz / 1000 ), bx, by - size * 0.6, P.c1, size * 0.9 );
					write( ctx, E < 0.01 ? uText( E * 1e6 ) : mText( E * 1e3 ), size, size * 1.3, P.c1, size, 'left' );
					write( ctx, timesText( k * k * k ), size, size * 2.6, P.muted, size * 0.9, 'left' );

				}
			} );
			fig.slider( sliderEl, 'hz', {
				label: 'How often the transformer cycles',
				map: ( t ) => 50 * Math.pow( 2000, t ),
				unmap: ( v ) => Math.log( v / 50 ) / Math.log( 2000 ),
				format: ( t ) => {

					const v = 50 * Math.pow( 2000, t );
					return v < 1000 ? `${ v.toFixed( 0 ) } times a second` : `${ ( v / 1000 ).toFixed( 1 ) } thousand times a second`;

				},
				color: P.c1
			} );
			return fig;

		}
	},
	{
		id: 'xfmr-cut',
		title: 'Inside the charger\'s transformer',
		text: 'Cut open, the charger\'s transformer is a plastic <span class="naz-c0">bobbin</span> on a ferrite core carrying three windings, the <span class="naz-c3">primary</span> of 560 microhenries that the mains side drives, the <span class="naz-c4">bias</span> winding with 3.9 times fewer turns that powers the controller, and the <span class="naz-c2">secondary</span> with 13.66 times fewer turns that feeds the USB socket through two flying leads, those ratios and the outline being its maker\'s while the core, the gap in its centre leg and the windings are drawn as assumed, because the maker publishes none of them, with 82, 21 and 6 turns chosen as whole numbers that give both ratios, wires sized so that these turns give the published resistances, and a gap of ' + INSIDE.gap.toFixed( 2 ) + ' millimetres, which is what 82 turns on this core need for 560 microhenries.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 0.42, 0 ] } ), t1 = transformerT1();
			s.root.add( t1.root );
			const section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 20 } );
			section.add( t1.coreA, { angle: 45, spacing: 0.55 } ).add( t1.coreB, { angle: - 45, spacing: 0.55 } ).add( t1.tube, { angle: 45, spacing: 0.25 } ).add( t1.bobbin, { angle: - 45, spacing: 0.4 } );
			section.add( t1.primary, { spacing: 0.08, contrast: 0.08 } ).add( t1.bias, { spacing: 0.08, contrast: 0.08 } ).add( t1.secondary, { spacing: 0.15, contrast: 0.1 } ).add( t1.tapes, { spacing: 0.1, contrast: 0.06 } ).add( t1.pins, { spacing: 0.1 } );
			const keep = keeper( t1.root, t1.centre ), y = INSIDE.axis, [ a ] = INSIDE.tube;
			const names = columns( [
				[ 'core', t1.coreA, 6.5, 13.6, 0 ], [ 'air gap', t1.coreA, 0, y + 0.6, 0 ],
				[ 'primary', t1.primary, - 1.6, y + a + 0.23, 0, P.c3 ], [ 'bias', t1.bias, 2.5, y - a - 0.62, 0, P.c4 ],
				[ 'secondary', t1.secondary, - 0.8, y + a + 1.18, 0, P.c2 ], [ 'bobbin', t1.bobbin, - 5.2, 12.3, 0, shade( P.c0, 0.75 ) ],
				[ 'flying leads', t1.flying, - 12.6, 1.5, - 7, P.c2 ]
			], 0.52 );
			const fig = new Figure( container, {
				aspect: shape( 1.35 ),
				control: s.control,
				label: 'The charger\'s transformer cut open along its axis to show its core, bobbin and three windings, named',
				params: { t: 1 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					section.local.constant = 20 * ( 1 - t );
					s.frame( f, keep( f, 0 ) * ( f.width < 560 ? 1.45 : 0.98 ), t1.centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.6, 0.95, f.params.t ) );
					label( ctx, 'core, gap and windings assumed', f.width / 2, f.height - labelSize( 14 ), { color: P.muted, size: labelSize( 14 ), alpha: smoothstep( 0.6, 0.95, f.params.t ) } );

				}
			} );
			fig.slider( sliderEl, 't', { label: 'How far the transformer is cut open', color: P.c3 } );
			return fig;

		}
	}
];
