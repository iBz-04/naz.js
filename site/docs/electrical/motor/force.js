// The push on a wire: a wire carrying a current across the gap between the magnets is pushed sideways, and a coil of such wire
// on a shaft is turned, but only until it faces the poles, where the push stops turning it and it settles.
import { Group, Vector3 } from 'naz.js';
import { Figure, Projection, Section, circle, forceArrow, labelSize, palette, parts, reading, sculpt, smoothstep, tone, turnArrow, vectorArrow, write } from 'naz.js/explain';
import { Currents, traceFieldLine } from 'naz.js/explain/sim';
import { stage, part } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { COPPER, ENAMEL, FERRITE, FieldLines, MOTOR, SHAFT, cutKeeper, inMagnet, magnetGeometry, note, shaftGeometry, strength, teslas, wireGeometry } from './magnets.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180, SIDES = [ 1, - 1 ];

/** Length of wire in the field, the length of the magnets and of the core, m. */
const LENGTH = MOTOR.magnet.length * 1e-3;

/** Force in millinewtons, to three figures. */
function millinewtons( F ) {

	const mN = Math.abs( F ) * 1e3;
	return mN >= 0.995 ? mN.toFixed( 2 ) : mN >= 0.0995 ? mN.toFixed( 3 ) : mN >= 0.00995 ? mN.toFixed( 4 ) : mN.toFixed( 5 );

}

/**
 * Field lines of an even field across the gap between the magnets, as the field of the magnets alone or with a wire's own
 * field added, traced from the north face of the magnet on +X until they reach the other magnet.
 *
 * @param {Currents} field - In metres and tesla.
 * @param {FieldLines} lines
 * @param {Object} o
 * @param {number} o.seeds - Lines from the face.
 * @param {number} o.span - Half the height of the face they start from, mm.
 * @param {number} [o.floor] - Field below which a line has faded out, T.
 * @param {number} [o.full]
 * @param {Float32Array} o.buffer
 * @param {Float32Array} o.fades
 * @param {Float64Array} o.point
 */
function gapLines( field, lines, { seeds, span, floor, full, buffer, fades, point } ) {

	const inner = MOTOR.magnet.inner;
	const source = {
		vector: ( x, y, z, out ) => field.field( x, y, z, out ),
		near: ( x, y ) => inMagnet( x * 1e3, y * 1e3 ) !== 0 ? 0 : - 1
	};
	for ( let k = 0; k < seeds; k ++ ) {

		const y = - span + 2 * span * ( k + 0.5 ) / seeds, x = Math.sqrt( inner * inner - y * y ) - 0.03;
		const n = traceFieldLine( source, x * 1e-3, y * 1e-3, 0, buffer, { step: 1e-4, maxStep: 6e-4, tolerance: 5e-8, sink: 1e-5, close: 0, bounds: [ - 0.012, - 0.012, - 0.01, 0.012, 0.012, 0.01 ] } );
		for ( let i = 0; i < n; i ++ ) {

			field.field( buffer[ i * 3 ], buffer[ i * 3 + 1 ], buffer[ i * 3 + 2 ], point );
			fades[ i ] = floor === undefined ? 1 : strength( Math.hypot( point[ 0 ], point[ 1 ], point[ 2 ] ), floor, full );

		}

		lines.add( buffer, n, fades, 1e3 );

	}

}

/**
 * A closed loop swept with an outline that is not round, such as a bundle of wires.
 *
 * @param {Array<Array<number>>} path - Points round the loop.
 * @param {Array<number>} up - The direction the outline's second axis keeps as near to as it can.
 * @param {Array<Array<number>>} outline - Points [ u, v ] of the section, counter-clockwise.
 * @return {BufferGeometry}
 */
function loopSweep( path, up, outline ) {

	const n = path.length, rings = [];
	for ( let i = 0; i < n; i ++ ) {

		const t = sculpt.unit( sculpt.sub( path[ ( i + 1 ) % n ], path[ ( i - 1 + n ) % n ] ) );
		const v = sculpt.unit( sculpt.add( up, t, - sculpt.dot( up, t ) ) ), u = sculpt.cross( v, t );
		rings.push( outline.map( ( [ a, b ] ) => sculpt.add( sculpt.add( path[ i ], u, a ), v, b ) ) );

	}

	return sculpt.loft( rings, { loop: true, crease: 70 } );

}

/**
 * The section of a bundle of round wires packed in rows: a rounded rectangle whose sides are the ridges of the outer wires.
 *
 * @param {number} across - Wires across the first axis.
 * @param {number} deep - Wires along the second.
 * @param {number} d - Wire diameter.
 * @return {Array<Array<number>>}
 */
function bundleOutline( across, deep, d ) {

	const out = [], w = across * d / 2, h = deep * d / 2, r = d / 2;
	const side = ( count, x0, y0, dx, dy, nx, ny ) => {

		for ( let k = 0; k < count; k ++ ) for ( let s = 0; s < 3; s ++ ) {

			const f = ( k + s / 3 ) / count, bulge = Math.sin( s / 3 * Math.PI ) * r * 0.35;
			out.push( [ x0 + dx * f + nx * bulge, y0 + dy * f + ny * bulge ] );

		}

	};

	side( across, - w, - h, 2 * w, 0, 0, - 1 );
	side( deep, w, - h, 0, 2 * h, 1, 0 );
	side( across, w, h, - 2 * w, 0, 0, 1 );
	side( deep, - w, h, 0, - 2 * h, - 1, 0 );
	return out;

}

/**
 * A rectangular coil of a hundred turns wound on a plastic former that is fixed to the shaft, in the plane of X and Z with
 * its two long sides at `radius` from the shaft; the turns at each end bow out round the hub of the former.
 *
 * @param {number} radius - Of the middle of each side, mm.
 * @return {{coil: BufferGeometry, former: BufferGeometry}}
 */
function coilOnFormer( radius ) {

	const d = MOTOR.wire.enamel * 2, across = 13, deep = 8, half = MOTOR.magnet.length / 2, end = half + across * d / 2, corner = 1.4, hub = 1.5;
	const bow = hub + deep * d / 2 + 0.15, path = [];
	// round the rectangle, bowing the ends away from the shaft
	const straight = ( x0, z0, x1, z1, steps ) => {

		for ( let i = 0; i < steps; i ++ ) {

			const x = x0 + ( x1 - x0 ) * i / steps, z = z0 + ( z1 - z0 ) * i / steps, onEnd = Math.abs( z ) > half + 0.01;
			const lift = onEnd ? bow * Math.cos( Math.min( 1, Math.abs( x ) / ( radius - corner ) ) * Math.PI / 2 ) : 0;
			path.push( [ x, lift, z ] );

		}

	};

	const arc = ( cx, cz, from ) => {

		for ( let i = 0; i < 6; i ++ ) {

			const a = from + i / 6 * Math.PI / 2;
			path.push( [ cx + corner * Math.cos( a ), 0, cz + corner * Math.sin( a ) ] );

		}

	};

	straight( radius, - end + corner, radius, end - corner, 16 );
	arc( radius - corner, end - corner, 0 );
	straight( radius - corner, end, - radius + corner, end, 24 );
	arc( - radius + corner, end - corner, Math.PI / 2 );
	straight( - radius, end - corner, - radius, - end + corner, 16 );
	arc( - radius + corner, - end + corner, Math.PI );
	straight( - radius + corner, - end, radius - corner, - end, 24 );
	arc( radius - corner, - end + corner, Math.PI * 1.5 );
	const coil = loopSweep( path, [ 0, 1, 0 ], bundleOutline( across, deep, d ) );

	// the former: a thin plate in the coil's plane round a hub bored for the shaft
	const inside = radius - across * d / 2 - 0.05, plate = 0.5, wing = Math.sqrt( hub * hub - plate * plate ), outline = parts.polygon( [
		[ wing, plate ], [ inside, plate ], [ inside, - plate ], [ wing, - plate ],
		...Array.from( { length: 13 }, ( _, i ) => {

			const a = - Math.asin( plate / hub ) - ( Math.PI - 2 * Math.asin( plate / hub ) ) * i / 12;
			return [ hub * Math.cos( a ), hub * Math.sin( a ) ];

		} ).slice( 1, - 1 ),
		[ - wing, - plate ], [ - inside, - plate ], [ - inside, plate ], [ - wing, plate ],
		...Array.from( { length: 13 }, ( _, i ) => {

			const a = Math.PI - Math.asin( plate / hub ) - ( Math.PI - 2 * Math.asin( plate / hub ) ) * i / 12;
			return [ hub * Math.cos( a ), hub * Math.sin( a ) ];

		} ).slice( 1, - 1 )
	] );
	outline.holes.push( parts.circlePath( 0, 0, MOTOR.core.shaft + 0.02 ) );
	const former = parts.extrude( outline, MOTOR.magnet.length, { chamfer: 0.12 } );
	return { coil, former };

}

/**
 * The arrows of the rule that ties the three directions together, drawn in a corner and turned with the model: the current,
 * the field and the push that come out square to each other.
 */
function triad( ctx, view, x, y, length, arrows, P, alpha ) {

	const size = labelSize( 15 );
	for ( const [ dx, dy, dz, color, text ] of arrows ) {

		const ex = x + ( view.xx * dx + view.yx * dy + view.zx * dz ) / view.scale * length, ey = y + ( view.xy * dx + view.yy * dy + view.zy * dz ) / view.scale * length;
		vectorArrow( ctx, x, y, ex, ey, color, 3, P.paper, alpha );
		const l = Math.hypot( ex - x, ey - y ) || 1;
		write( ctx, text, ex + ( ex - x ) / l * size * 0.9, ey + ( ey - y ) / l * size * 0.9, color, size, 'center', alpha );

	}

	circle( ctx, x, y, 2.5, P.ink );

}

export const figures = [
	{
		id: 'push-wire',
		title: 'A wire in the gap',
		text: 'Put a wire carrying a <span class="naz-c1">current</span> across the gap between the magnets and its rings of field add to the magnets\' <span class="naz-c3">field</span> on one side and cancel it on the other, so the lines crowd on one side and bend round it like stretched elastic, and the wire is pushed towards the side where they are thin with a <span class="naz-c5">force</span> F = B I l at right angles to both the current and the field, which bends the lines visibly only when the magnets\' field is made hundreds of times weaker than the motor\'s but is there at any strength.',
		controls: [ 'slider', 'slider' ],
		build( container, currentEl, fieldEl ) {

			const P = palette(), s = stage( { euler: [ 0.36, - 0.5, 0 ] } ), centre = new Vector3( 0, 0, - 3 ), reach = 11;
			const magnets = [ part( magnetGeometry( 1 ), FERRITE ), part( magnetGeometry( - 1 ), FERRITE ) ];
			const w = wireGeometry( - reach, reach, 1.5 ), wire = new Group(), enamel = part( w.enamel, ENAMEL, { threshold: 60 } ), copper = part( w.copper, COPPER, { threshold: 60 } );
			wire.add( enamel, copper );
			wire.rotation.x = Math.PI / 2;
			s.root.add( ...magnets, wire );
			const keep = cutKeeper( s.root, centre );
			// cut through the middle, where the lines are drawn
			const section = new Section( s.root );
			section.add( magnets[ 0 ], { angle: 45, spacing: 0.6 } ).add( magnets[ 1 ], { angle: 45, spacing: 0.6 } ).add( enamel, { spacing: 0.05, outline: false } ).add( copper, { spacing: 0.05, outline: false } );
			const lines = new FieldLines( 20000, { color: P.c3, width: 1.25 } );
			lines.position.z = 0.04;
			s.root.add( lines );

			// the magnets' field across the gap taken as even, and the wire's own field added to it for the lines
			const both = new Currents( 2 ), magnetsOnly = new Currents( 1 ), half = LENGTH / 2;
			const wireA = [ 0, 0, - reach * 1e-3 ], wireB = [ 0, 0, reach * 1e-3 ], inA = [ 0, 0, - half ], inB = [ 0, 0, half ];
			both.segment( wireA, wireB, 0 );
			const buffer = new Float32Array( 3 * 1500 ), fades = new Float32Array( 1500 ), point = new Float64Array( 3 ), force = new Float64Array( 3 );
			const view = new Projection(), state = { drawn: '', force: 0, fieldText: '', forceText: '', formula: '' }, t = tone( P.c5 );
			const ring = { buffer, fades, point };
			const currentReading = reading( 'current  {0} A', 2 ), arrows = [[ 0, 0, 1, P.c1, 'I' ], [ - 1, 0, 0, P.c3, 'B' ], [ 0, - 1, 0, P.c5, 'F' ]];

			/** The rings that close round the wire inside the point where its field and the magnets' cancel. */
			function rings( B, I, step ) {

				const k = 2e-7 * Math.abs( I ), rStar = k / Math.max( B, 1e-9 ), r0 = MOTOR.wire.enamel * 1e-3 * 1.5;
				if ( rStar <= r0 * 1.2 ) return;
				const total = k * Math.log( rStar / r0 ) - B * ( rStar - r0 ), count = Math.min( 12, Math.floor( total / step ) ), side = I > 0 ? - 1 : 1;
				for ( let c = 0; c < count; c ++ ) {

					// the distance out from the wire at which the flux from the wire's surface reaches each step
					const want = ( c + 0.5 ) * step;
					let lo = r0, hi = rStar;
					for ( let it = 0; it < 40; it ++ ) {

						const m = ( lo + hi ) / 2;
						if ( k * Math.log( m / r0 ) - B * ( m - r0 ) < want ) lo = m;
						else hi = m;

					}

					const n = traceFieldLine( both, 0, side * lo, 0, buffer, { step: lo * 0.05, maxStep: lo * 0.3, tolerance: lo * 1e-4, sink: 0, close: lo * 0.05, maxPoints: 1500 } );
					for ( let i = 0; i < n; i ++ ) fades[ i ] = 1;
					lines.add( buffer, n, fades, 1e3 );

				}

			}

			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'A wire across the gap between the two magnets, the field lines bending round it and the push on it',
				params: { current: 1.4, field: 0.0005 },
				draw( f, ctx ) {

					const I = f.params.current, B = f.params.field, key = I + ' ' + B;
					if ( state.drawn !== key ) {

						state.drawn = key;
						both.uniform[ 0 ] = - B;
						both.current[ 0 ] = I;
						magnetsOnly.uniform[ 0 ] = - B;
						lines.clear();
						const seeds = 17, span = 5.0;
						gapLines( both, lines, Object.assign( ring, { seeds, span } ) );
						rings( B, I, B * 2 * span * 1e-3 / seeds );
						lines.commit();
						// the push on the part of the wire that lies between the magnets, from the magnets' field alone
						magnetsOnly.force( inA, inB, I, force );
						state.force = force[ 1 ];
						state.fieldText = `field  ${ teslas( B ) }`;
						state.forceText = `force  ${ millinewtons( force[ 1 ] ) } mN`;
						state.formula = `F = B I l = ${ teslas( B ) } × ${ Math.abs( I ).toFixed( 2 ) } A × 12 mm`;

					}

					s.frame( f, keep( f, 10 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					view.set( f, s.root, s.camera );
					const size = labelSize( 17 ), r = MOTOR.magnet.inner + 1.3;
					write( ctx, 'N', view.x( r, 0, 0 ), view.y( r, 0, 0 ), P.c5, size );
					write( ctx, 'S', view.x( - r, 0, 0 ), view.y( - r, 0, 0 ), P.muted, size );

					// the push, drawn longer for a larger force on a scale of tenfold steps, since it ranges over thousands
					const F = state.force, mag = Math.abs( F ), len = mag > 1e-7 ? 14 + 16 * Math.log10( mag / 1e-7 ) : 0, dir = Math.sign( F );
					const cx = view.x( 0, 0, 0 ), cy = view.y( 0, 0, 0 ), tx = view.x( 0, dir, 0 ) - cx, ty = view.y( 0, dir, 0 ) - cy, tl = Math.hypot( tx, ty ) || 1;
					forceArrow( ctx, cx + tx / tl * 6, cy + ty / tl * 6, cx + tx / tl * ( 6 + len ), cy + ty / tl * ( 6 + len ), t );
					const ax = view.x( 0, 0, - 6.5 ), ay = view.y( 0, 0, - 6.5 ), bx = view.x( 0, 0, - 6.5 + 2.6 * Math.sign( I ) ), by = view.y( 0, 0, - 6.5 + 2.6 * Math.sign( I ) );
					vectorArrow( ctx, ax, ay, bx, by, P.c1, 3.2, P.paper, smoothstep( 0, 0.08, Math.abs( I ) ) );

					note( ctx, 0, currentReading( I ), P.c1 );
					note( ctx, 1, state.fieldText, P.c3 );
					note( ctx, 2, state.forceText, P.c5 );
					const small = narrow() ? 0.8 : 1;
					arrows[ 0 ][ 2 ] = I < 0 ? - 1 : 1;
					arrows[ 2 ][ 1 ] = F < 0 ? - 1 : 1;
					triad( ctx, view, f.width - 58 * small, f.height - 54 * small, 34 * small, arrows, P, 1 );
					write( ctx, state.formula, 12, f.height - size * 1.0, P.muted, labelSize( 14 ), 'left' );

				}
			} );
			fig.slider( currentEl, 'current', { label: 'Current in the wire', map: ( v ) => - 2.1 + 4.2 * v, unmap: ( I ) => ( I + 2.1 ) / 4.2, color: P.c1, format: ( v ) => `${ ( - 2.1 + 4.2 * v ).toFixed( 2 ) } amperes` } );
			fig.slider( fieldEl, 'field', { label: 'Field of the magnets', map: ( v ) => 2e-4 * Math.pow( 1000, v ), unmap: ( B ) => Math.log( B / 2e-4 ) / Math.log( 1000 ), color: P.c3, format: ( v ) => teslas( 2e-4 * Math.pow( 1000, v ) ) } );
			return fig;

		}
	},
	{
		id: 'push-coil',
		title: 'A coil that turns, and stops',
		text: 'Wind the wire into a rectangular coil on a shaft and the <span class="naz-c5">pushes</span> on its two sides are opposite, so they turn it, with a <span class="naz-c2">torque</span> that is largest when the coil lies along the field and falls to nothing when it faces the poles, and once the coil has swung past that dead point the torque reverses and pulls it back, so that, shown here twenty-five times slower than it happens and with the friction of the real motor, it swings to and fro and settles facing the poles, unless you reverse the current.',
		controls: [ 'slider' ],
		build( container, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.3, 0 ] } ), centre = new Vector3( 0, 0, - 1 ), radius = 4.85;
			const magnets = [ part( magnetGeometry( 1 ), FERRITE ), part( magnetGeometry( - 1 ), FERRITE ) ];
			const { coil, former } = coilOnFormer( radius ), rotor = new Group();
			rotor.add( part( coil, ENAMEL, { threshold: 89, width: 0.9 } ), part( former, '#E6E0D2' ), part( shaftGeometry( - 11, 9 ), SHAFT ) );
			s.root.add( ...magnets, rotor );
			const keep = keeper( s.root, centre );
			const lines = new FieldLines( 4000, { color: P.c3, width: 1.1 } );
			lines.position.z = - MOTOR.magnet.length / 2 + 0.3;
			s.root.add( lines );

			// the even field of 0.14 T across the gap, and the coil's corners for working out its torque
			const B = MOTOR.gap, N = MOTOR.wire.turns, half = LENGTH / 2, r = radius * 1e-3, J = 1.2e-7, friction = 0.272e-3;
			const sideA = new Float64Array( [ 0, 0, - LENGTH / 2 ] ), sideB = new Float64Array( [ 0, 0, LENGTH / 2 ] );
			const field = new Currents( 1 ), corners = new Float64Array( 12 ), about = new Float64Array( 3 ), torque = new Float64Array( 3 ), push = new Float64Array( 3 );
			field.uniform[ 0 ] = - B;
			gapLines( field, lines, { seeds: 11, span: 5.0, buffer: new Float32Array( 3 * 600 ), fades: new Float32Array( 600 ), point: new Float64Array( 3 ) } );
			lines.commit();

			/** The torque on the coil about the shaft with its first side at an angle, N m, from the pushes on its four sides. */
			function torqueAt( angle, I ) {

				const c = Math.cos( angle ) * r, sn = Math.sin( angle ) * r;
				corners[ 0 ] = c;
				corners[ 1 ] = sn;
				corners[ 2 ] = - half;
				corners[ 3 ] = c;
				corners[ 4 ] = sn;
				corners[ 5 ] = half;
				corners[ 6 ] = - c;
				corners[ 7 ] = - sn;
				corners[ 8 ] = half;
				corners[ 9 ] = - c;
				corners[ 10 ] = - sn;
				corners[ 11 ] = - half;
				return field.torque( corners, N * I, about, torque, 4 )[ 2 ];

			}

			// angle of the first side from +X; it starts most of a half turn from the dead point
			const sim = { angle: 0, speed: 0, still: 0, torque: 0 }, trail = new Float32Array( 2 * 1200 ), table = new Float32Array( 121 ), state = { drawn: NaN, head: 0, count: 0 };
			const start = ( f ) => {

				sim.angle = - Math.PI / 2 + 165 * DEG;
				sim.speed = 0;
				sim.still = 0;
				state.count = 0;
				if ( f ) f.wake();

			};

			start();
			const graph = new Graph( { x: [ - 180, 180 ], y: [ - 4.5, 4.5 ], across: 'angle of the coil, degrees', up: 'torque, mN m', xs: [ - 180, - 90, 0, 90, 180 ], ys: [ - 4, - 2, 0, 2, 4 ], xText: ( v ) => String( v ).replace( '-', '−' ), yText: ( v ) => String( v ).replace( '-', '−' ) } );
			const out = areas(), room = { x: 0, y: 0, w: 0, h: 0 }, view = new Projection(), turn = tone( P.c2 ), push5 = tone( P.c5 ), sub = { width: 0, height: 0, left: 0, top: 0 };
			const torqueReading = reading( 'torque  {0} mN m', 2 ), currentReading = reading( 'current  {0} A in each of 100 turns', 2 );
			const curveAt = ( deg ) => table[ Math.max( 0, Math.min( 120, Math.round( ( deg + 180 ) / 3 ) ) ) ], dashed = { width: 1.2, dash: [ 4, 4 ] };
			const phase = ( a ) => ( ( a + Math.PI / 2 ) % TAU + TAU + Math.PI ) % TAU - Math.PI; // angle from the dead point, -π to π
			const fig = new Figure( container, {
				aspect: wide( 2.0, 0.6 ),
				control: s.control,
				simulated: true,
				resettable: true,
				fixedStep: 1 / 240,
				settled: () => sim.still > 1.5,
				reset: () => start(),
				label: 'A rectangular coil on a shaft between the two magnets, turning and settling, beside a graph of its torque against its angle',
				params: { current: 1.4 },
				step( f, h ) {

					// slowed twenty-five times; each step of the figure is several short steps of the coil's motion
					const I = f.params.current, dt = h / 25 / 8;
					for ( let k = 0; k < 8; k ++ ) {

						const T = torqueAt( sim.angle, I );
						sim.torque = T;
						if ( sim.speed === 0 && Math.abs( T ) <= friction ) continue; // held by friction
						const drag = sim.speed !== 0 ? - Math.sign( sim.speed ) * friction : - Math.sign( T ) * friction;
						const before = sim.speed;
						sim.speed += ( T + drag - 2e-8 * sim.speed ) / J * dt;
						if ( before !== 0 && Math.sign( sim.speed ) !== Math.sign( before ) && Math.abs( T ) <= friction ) sim.speed = 0;
						sim.angle += sim.speed * dt;

					}

					sim.still = sim.speed === 0 ? sim.still + h : 0;
					const i = state.head;
					trail[ i * 2 ] = phase( sim.angle ) / DEG;
					trail[ i * 2 + 1 ] = sim.torque * 1e3;
					state.head = ( i + 1 ) % 1200;
					state.count = Math.min( 1200, state.count + 1 );

				},
				draw( f, ctx ) {

					const I = f.params.current;
					if ( state.drawn !== I ) {

						state.drawn = I;
						for ( let k = 0; k <= 120; k ++ ) table[ k ] = torqueAt( ( - 180 + 3 * k ) * DEG - Math.PI / 2, I ) * 1e3;
						if ( sim.still > 0 ) sim.torque = torqueAt( sim.angle, I );

					}

					const [ a, b ] = panes( out, f, 0.5, 0.52 );
					rotor.rotation.z = sim.angle;
					sub.width = a.w;
					sub.height = a.h;
					s.frame( sub, keep( sub, 13.5 ), centre );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					view.set( sub, s.root, s.camera );
					const size = labelSize( 17 ), rr = MOTOR.magnet.inner + 1.3;
					write( ctx, 'N', view.x( rr, 0, 0 ), view.y( rr, 0, 0 ), P.c5, size );
					write( ctx, 'S', view.x( - rr, 0, 0 ), view.y( - rr, 0, 0 ), P.muted, size );

					// the pushes on the two long sides, and the turn they make
					const c = Math.cos( sim.angle ) * radius, sn = Math.sin( sim.angle ) * radius;
					sideA[ 0 ] = sideB[ 0 ] = c * 1e-3;
					sideA[ 1 ] = sideB[ 1 ] = sn * 1e-3;
					field.force( sideA, sideB, N * I, push );
					const k = 4.5 / ( B * 2.1 * N * LENGTH );
					for ( const side of SIDES ) {

						const x0 = view.x( side * c, side * sn, 0 ), y0 = view.y( side * c, side * sn, 0 );
						const x1 = view.x( side * c, side * sn + side * push[ 1 ] * k, 0 ), y1 = view.y( side * c, side * sn + side * push[ 1 ] * k, 0 );
						forceArrow( ctx, x0, y0, x1, y1, push5, 0.8 );

					}

					const T = sim.torque, ox = view.x( 0, 0, 0 ), oy = view.y( 0, 0, 0 ), scale = view.scale;
					turnArrow( ctx, ox, oy, scale * 8.2, - Math.PI / 2, - Math.sign( T ) * Math.min( 2.2, Math.abs( T ) / 4.5e-3 * 2.2 ), turn, 0.85 );
					note( ctx, 0, currentReading( I ), P.c1 );
					note( ctx, 1, torqueReading( T * 1e3 ), P.c2 );

					// the graph: the torque at every angle for this current, and where the coil has been
					// leave the reset button its corner
					room.x = b.x;
					room.y = b.y;
					room.w = b.w - ( narrow() ? 0 : 8 );
					room.h = b.h - 30;
					graph.frame( ctx, room );
					graph.curve( ctx, curveAt, P.muted, dashed );
					ctx.save();
					ctx.lineWidth = 2.2;
					ctx.strokeStyle = P.c2;
					let px = NaN, py = NaN;
					for ( let n = 0; n < state.count; n ++ ) {

						// older parts of the trail fade, and a jump from one end of the graph to the other is not joined
						const i = ( state.head - state.count + n + 1200 ) % 1200, x = graph.px( trail[ i * 2 ] ), y = graph.py( trail[ i * 2 + 1 ] );
						ctx.globalAlpha = 0.15 + 0.85 * n / state.count;
						if ( n > 0 && Math.abs( x - px ) < graph.box.w / 2 ) {

							ctx.beginPath();
							ctx.moveTo( px, py );
							ctx.lineTo( x, y );
							ctx.stroke();

						}

						px = x;
						py = y;

					}

					ctx.restore();
					const gx = graph.px( phase( sim.angle ) / DEG ), gy = graph.py( T * 1e3 );
					circle( ctx, gx, gy, 5, P.c2 );
					// the coil comes to rest facing the poles one way round, or the other way round when the current is reversed
					const small = labelSize( 13 ), low = graph.box.y + graph.box.h - small * 0.8;
					if ( I >= 0 ) write( ctx, 'dead point', graph.px( 0 ), low, P.muted, small );
					else write( ctx, 'dead point', graph.px( 180 ) - 4, low, P.muted, small, 'right' );

				}
			} );
			fig.slider( currentEl, 'current', { label: 'Current in the coil', map: ( v ) => - 2.1 + 4.2 * v, unmap: ( I ) => ( I + 2.1 ) / 4.2, color: P.c1, format: ( v ) => `${ ( - 2.1 + 4.2 * v ).toFixed( 2 ) } amperes` } );
			return fig;

		}
	}
];
