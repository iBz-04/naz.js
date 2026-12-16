// The crankshaft and what carries it: journals, bearings, the block, the stroke and the flywheel.
import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, Vector3 } from 'naz.js';
import {
	ENGINE, Figure, HeadlightMaterial, inkEdges, tint, palette, parts, withAlpha, shade, label, labelSize, line, arrow, circle, smoothstep
} from 'naz.js/explain';
import { stage, engineStage, part, turn, STEEL, DARK, IRON } from './common.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;

// --- parts built here ----------------------------------------------------------

/**
 * A flanged hexagon bolt along Y: the underside of its flange sits on the origin and the shank
 * runs down -Y, with a thread drawn on its lower part.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=4] - Shank radius.
 * @param {number} [o.length=30] - Length under the head.
 * @param {number} [o.thread=0.6] - Fraction of the shank that carries the thread.
 * @return {BufferGeometry}
 */
export function boltGeometry( { radius = 4, length = 30, thread = 0.6 } = {} ) {

	const r = radius, c = r * 0.18, flange = r * 2.1, lip = r * 0.35, across = r * 1.75, head = r * 1.35, n = 24;
	const shank = parts.revolve( [[ 0, - length ], [ r - c, - length ], [ r, - length + c ], [ r, 0 ], [ 0, 0 ]], n );
	const washer = parts.revolve( [[ 0, 0 ], [ flange, 0 ], [ flange, lip * 0.5 ], [ across * 0.95, lip ], [ 0, lip ]], 32 );
	const hex = parts.finish( new CylinderGeometry( across, across, head, 6 ).translate( 0, lip + head / 2, 0 ) );
	// the thread is one helix inked on the shank, stepping round the same facets as the shank itself
	const ink = [], pitch = r * 0.42, turns = Math.floor( length * thread / pitch );
	for ( let i = 0; i < turns * n; i ++ ) {

		const a0 = i / n * TAU, a1 = ( i + 1 ) / n * TAU, y0 = - length + c + i / n * pitch, y1 = y0 + pitch / n;
		ink.push( r * Math.sin( a0 ), y0, r * Math.cos( a0 ), r * Math.sin( a1 ), y1, r * Math.cos( a1 ) );

	}

	return parts.assemble( [ shank, washer, hex ], ink );

}

/**
 * One half of a plain bearing, as an arc from 0 to 180 degrees about Z with its crown up: a steel
 * back with a locating tab at one parting face, lined with bearing metal. A grooved shell has an
 * oil groove round the middle of its lining and a hole through the back at the crown to feed it.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=27] - Radius of the journal it runs on.
 * @param {number} [o.thickness=2.6] - Back and lining together.
 * @param {number} [o.lining=1]
 * @param {number} [o.width=24]
 * @param {boolean} [o.grooved=true]
 * @param {number} [o.groove=5] - Width of the oil groove.
 * @param {number} [o.hole=1.8] - Radius of the oil hole.
 * @return {{back: BufferGeometry, lining: BufferGeometry}}
 */
export function bearingShellGeometry( { radius = 27, thickness = 2.6, lining = 1, width = 24, grooved = true, groove = 5, hole = 1.8 } = {} ) {

	const r0 = radius, r1 = radius + lining, r2 = radius + thickness, steel = r2 - r1, back = [], lined = [];
	if ( grooved ) {

		// the back around the oil hole is a small flat plate with the hole through it, bent to the shell's curve
		const half = ( hole + 0.8 ) / r1, R = r1 + steel / 2, L = 2 * half * R;
		const plate = parts.polygon( [[ - L / 2, - width / 2 ], [ L / 2, - width / 2 ], [ L / 2, width / 2 ], [ - L / 2, width / 2 ]] );
		plate.holes.push( parts.circlePath( 0, 0, hole ) );
		const patch = new ExtrudeGeometry( plate, { depth: steel, bevelEnabled: false, curveSegments: 20 } ), p = patch.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) {

			const a = Math.PI / 2 + p.getX( i ) / R, r = r1 + p.getZ( i );
			p.setXYZ( i, r * Math.cos( a ), r * Math.sin( a ), p.getY( i ) );

		}

		back.push( parts.extrude( parts.sector( r1, r2, 0, Math.PI / 2 - half ), width ), parts.finish( patch ), parts.extrude( parts.sector( r1, r2, Math.PI / 2 + half, Math.PI ), width ) );
		for ( const side of [ 1, - 1 ] ) lined.push( parts.extrude( parts.sector( r0, r1, 0, Math.PI ), ( width - groove ) / 2, { curveSegments: 64 } ).translate( 0, 0, side * ( width + groove ) / 4 ) );

	} else {

		back.push( parts.extrude( parts.sector( r1, r2, 0, Math.PI ), width, { curveSegments: 64 } ) );
		lined.push( parts.extrude( parts.sector( r0, r1, 0, Math.PI ), width, { curveSegments: 64 } ) );

	}

	// the tab is pressed out of the back beside one parting face, and keeps the shell from turning or sliding
	back.push( parts.extrude( parts.sector( r2 - 0.3, r2 + 1.3, 0, 0.16 ), 5, { curveSegments: 6 } ).translate( 0, 0, width / 2 - 2.5 ) );
	return { back: parts.assemble( back, [], true ), lining: parts.assemble( lined ) };

}

// Slices that touch must share every corner for their joint to vanish, but a corner lying on a straight edge is dropped
// when the face is triangulated: set a hair off the line, it survives and still counts as the same corner.
const HAIR = 4e-4;

/**
 * One half of a main bearing housing in the XY plane, split along y = 0. It is laid up from slices
 * along Z, so that one of them can carry the pocket for a shell's tab, and each slice has a middle
 * drawn from the front and a lug on either side drawn from above, one of them with the bolt hole.
 *
 * @param {function(boolean): Shape} outline - The middle's outline between x = -42 and 42, with the tab pocket when asked.
 * @param {Array<number>} slot - Z range of the slice that has the pocket.
 * @param {number} y0 - The lugs reach from this height...
 * @param {number} y1 - ...to this one.
 * @param {number} [width=30]
 * @return {BufferGeometry}
 */
function housingHalf( outline, slot, y0, y1, width = 30 ) {

	const pieces = [], cuts = [ - width / 2, slot[ 0 ], slot[ 1 ], width / 2 ];
	for ( let i = 0; i < 3; i ++ ) {

		const z0 = cuts[ i ], z1 = cuts[ i + 1 ];
		pieces.push( parts.extrude( outline( i === 1 ), z1 - z0, { curveSegments: 48 } ).translate( 0, 0, ( z0 + z1 ) / 2 ) );
		for ( const side of [ 1, - 1 ] ) {

			// seen from above, where the shape's y runs along -Z
			const lug = parts.polygon( [[ side * 42, - z1 ], [ side * 75, - z1 ], [ side * 75, - z0 ], [ side * 42, - z0 ]] );
			if ( z0 < - 6 && z1 > 6 ) lug.holes.push( parts.circlePath( side * 58.5, 0, 5.4 ) );
			pieces.push( parts.extrude( lug, y1 - y0 ).rotateX( - Math.PI / 2 ).translate( 0, ( y0 + y1 ) / 2, 0 ) );

		}

	}

	return parts.assemble( pieces, [], true );

}

/**
 * The saddle of a main bearing: the slice of the block's bulkhead that holds the grooved shell,
 * drawn the way the block lies on the bench, with the bearing opening upwards.
 *
 * @param {number} [bore=29.65] - Radius of the housing the shells are pressed into.
 * @return {BufferGeometry}
 */
export function mainSaddleGeometry( bore = 29.65 ) {

	return housingHalf( ( pocket ) => {

		const s = new Shape();
		s.moveTo( 42, 0 );
		s.lineTo( bore + 1.6, pocket ? 0 : - HAIR );
		s.absarc( 0, 0, pocket ? bore + 1.6 : bore, 0, - 0.19, true );
		s.absarc( 0, 0, bore, - 0.19, - Math.PI, true );
		s.lineTo( - 42, 0 );
		s.lineTo( - 42, - 40 );
		s.lineTo( - 30, - 70 );
		s.lineTo( 30, - 70 );
		s.lineTo( 42, - 40 );
		s.closePath();
		return s;

	}, [ - 12, - 7 ], - 40, 0 );

}

/**
 * The cap of a main bearing, which holds the plain shell and is bolted down onto the saddle.
 *
 * @param {number} [bore=29.65]
 * @return {BufferGeometry}
 */
export function mainCapGeometry( bore = 29.65 ) {

	return housingHalf( ( pocket ) => {

		const s = new Shape();
		s.moveTo( 42, 0 );
		s.lineTo( 42, 18 );
		s.bezierCurveTo( 40, 36, 24, 50, 0, 50 );
		s.bezierCurveTo( - 24, 50, - 40, 36, - 42, 18 );
		s.lineTo( - 42, 0 );
		s.lineTo( - bore, 0 );
		s.absarc( 0, 0, bore, Math.PI, 0.19, true );
		s.absarc( 0, 0, pocket ? bore + 1.6 : bore, 0.19, 0, true );
		s.lineTo( bore + 1.6, pocket ? 0 : HAIR );
		s.closePath();
		return s;

	}, [ 7, 12 ], 0, 18 );

}

/**
 * A starter motor along Z, its drive end at the origin and the motor reaching towards +Z, with the
 * solenoid that throws the pinion riding on top.
 *
 * @return {{body: BufferGeometry, solenoid: BufferGeometry}}
 */
export function starterMotorGeometry() {

	const along = ( g ) => g.rotateX( Math.PI / 2 );
	const body = along( parts.revolve( [
		[ 0, 0 ], [ 13, 0 ], [ 15, 2 ], [ 15, 12 ], [ 30, 16 ], [ 33, 19 ], [ 33, 30 ], [ 36, 30 ], [ 36, 36 ], [ 33, 36 ], [ 33, 118 ], [ 36, 118 ], [ 36, 124 ], [ 33, 124 ],
		[ 33, 132 ], [ 29, 138 ], [ 12, 138 ], [ 12, 143 ], [ 0, 143 ]
	], 56 ) );
	const solenoid = along( parts.revolve( [[ 0, 22 ], [ 15, 22 ], [ 17, 24 ], [ 17, 96 ], [ 15, 98 ], [ 7, 98 ], [ 7, 104 ], [ 4, 104 ], [ 4, 110 ], [ 0, 110 ]], 40 ) ).translate( 0, 52, 0 );
	// the saddle that joins the solenoid to the motor
	const saddle = parts.extrude( parts.polygon( [[ - 12, 28 ], [ 12, 28 ], [ 12, 40 ], [ - 12, 40 ]] ), 60 ).translate( 0, 0, 60 );
	return { body, solenoid: parts.assemble( [ solenoid, saddle ] ) };

}

// --- helpers -------------------------------------------------------------------

/** Writes the caption of the step a slider is on at the foot of a figure, each fading into the next. */
function caption( f, ctx, steps, t, color ) {

	const size = labelSize( 18 );
	for ( const [ from, to, text ] of steps ) {

		const fade = Math.min( smoothstep( from, from + 0.03, t ), 1 - smoothstep( to - 0.03, to, t ) ); // one is gone before the next appears
		label( ctx, text, f.width / 2, f.height - size * 1.1, { color, size, alpha: fade } );

	}

}

/**
 * Eccentricity of a journal in a short plain bearing, as a fraction of the clearance, for a duty
 * number that grows with speed and falls with load: 1 is metal on metal, 0 is a centred shaft.
 *
 * @param {number} duty
 * @return {number}
 */
function eccentricity( duty ) {

	if ( duty <= 0 ) return 1;
	let lo = 0, hi = 1;
	for ( let i = 0; i < 30; i ++ ) {

		const e = ( lo + hi ) / 2, q = 1 - e * e;
		if ( q * q / ( Math.PI * e * Math.sqrt( Math.PI * Math.PI * q + 16 * e * e ) ) > duty ) lo = e;
		else hi = e;

	}

	return ( lo + hi ) / 2;

}

const BEARING_STEPS = [
	[ - 0.1, 0.26, 'the grooved shell drops into the saddle of the block' ],
	[ 0.26, 0.52, 'the plain shell is pressed into the cap' ],
	[ 0.52, 0.78, 'the cap closes the bearing' ],
	[ 0.78, 1.1, 'and two bolts clamp it down' ]
];

const FLYWHEEL_STEPS = [
	[ - 0.1, 0.30, 'the flywheel slides onto the flange of the crankshaft' ],
	[ 0.30, 0.58, 'six bolts hold it there' ],
	[ 0.58, 0.72, 'the starter throws its pinion into the ring of teeth' ],
	[ 0.72, 1.1, 'and turns the engine over' ]
];

// what the crank train figures leave out of the engine
const BARE = { cylinders: 4, castings: false, valveTrain: false, flywheel: false, gas: false, plugs: false, injectors: false };

// --- figures ---------------------------------------------------------------------

export const figures = [
	{
		id: 'crankshaft',
		title: 'The crankshaft',
		text: 'The crankshaft of a four-cylinder engine turns on five <span class="naz-c3">main journals</span> that lie along one axis, and between them four <span class="naz-c5">crank pins</span> stand off to the side to take the connecting rods, each held by a pair of <span class="naz-c0">webs</span> whose heavy lower halves balance the pin and the rod that hangs on it.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.3, 0.95, 0 ] } ), shaft = parts.crankshaftGeometry( { cylinders: 4 } ), crank = new Group(), centre = new Vector3( 0, 0, 24 );
			crank.add( part( shaft.webs, P.c0 ), part( shaft.mains, P.c3 ), part( shaft.pins, P.c5 ), part( shaft.ends, STEEL ) );
			s.root.add( crank );
			return new Figure( container, {
				aspect: 1.6,
				animated: true,
				control: s.control,
				label: 'A four-cylinder crankshaft turning, its main journals, crank pins and webs in different colours',
				params: { angle: 0 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle + dt * 1.4 ) % TAU;

				},
				draw( f ) {

					crank.rotation.z = f.params.angle;
					s.frame( f, 172, centre );
					f.renderScene( s.scene, s.camera );

				}
			} );

		}
	},
	{
		id: 'crank-pistons',
		title: 'Rods and pistons',
		text: 'A <span class="naz-c3">connecting rod</span> hangs each <span class="naz-c0">piston</span> from its pin on the <span class="naz-c2">crankshaft</span>, and because the pins of the two outer cylinders point one way and those of the two inner ones the other, one pair of pistons is always rising while the other pair falls.',
		controls: [],
		build( container ) {

			const { engine, scene, camera, control, frame } = engineStage( BARE, { euler: [ 0.26, 0.9, 0 ], half: 205, centre: [ 0, 74, 24 ] } );
			return new Figure( container, {
				aspect: 1.25,
				animated: true,
				control,
				label: 'A crankshaft with its four connecting rods and pistons, running',
				params: { angle: 0 },
				update: turn,
				draw( f ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );

				}
			} );

		}
	},
	{
		id: 'main-bearings',
		title: 'Main bearings',
		text: 'Each main journal runs in a bearing made of two thin steel shells lined with a soft <span class="naz-c1">bearing metal</span>, one pressed into the saddle of the block and one into a cap bolted over it, and while a small tab keeps each shell from turning, the groove and the hole in the one that sits in the block lead oil in to the journal.',
		controls: [ 'slider' ],
		build( container, stepEl ) {

			const P = palette(), s = stage( { euler: [ 0.5, - 0.6, 0 ] } ), centre = new Vector3( 0, 55, 0 );
			const shell = ( grooved ) => {

				const g = bearingShellGeometry( { grooved } ), group = new Group();
				group.add( part( g.back, STEEL ), part( g.lining, P.c1 ) );
				return group;

			};

			const lower = shell( true ), upper = shell( false ), cap = part( mainCapGeometry(), STEEL ), boltG = boltGeometry( { radius: 5, length: 58 } );
			const bolts = [ 1, - 1 ].map( ( side ) => {

				const bolt = part( boltG, DARK );
				bolt.position.x = side * 58.5;
				return bolt;

			} );
			lower.rotation.x = Math.PI; // crown down, to lie in the saddle
			s.root.add( part( mainSaddleGeometry(), IRON ), lower, upper, cap, ...bolts );

			const fig = new Figure( container, {
				aspect: 1,
				control: s.control,
				label: 'The two shells of a main bearing being fitted into the saddle and the cap, and the cap bolted down',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t, seated = smoothstep( 0.02, 0.24, t ), pressed = smoothstep( 0.28, 0.5, t ), closed = smoothstep( 0.54, 0.76, t ), tight = smoothstep( 0.8, 0.98, t );
					lower.position.y = 46 * ( 1 - seated );
					cap.position.y = 104 * ( 1 - closed );
					upper.position.y = cap.position.y - 40 * ( 1 - pressed );
					for ( const bolt of bolts ) {

						bolt.position.y = cap.position.y + 18 + 62 * ( 1 - tight );
						bolt.rotation.y = - 62 * ( 1 - tight ) / 2.1 * TAU; // one turn for every pitch of the thread

					}

					s.frame( f, 156, centre );
					f.renderScene( s.scene, s.camera );
					caption( f, ctx, BEARING_STEPS, t, P.text );

				}
			} );
			fig.slider( stepEl, 't', { label: 'Fitting the bearing', value: 0, color: P.c1, format: ( t ) => `${ Math.round( t * 100 ) } percent fitted` } );
			return fig;

		}
	},
	{
		id: 'oil-film',
		title: 'A film of oil',
		text: 'A turning journal never touches its shells, because it drags the <span class="naz-c0">oil</span> round with it in layers, the ones against the journal moving fastest and the ones against the bearing hardly at all, and where they are swept into the narrowing gap under the load they build up a <span class="naz-c5">pressure</span> that lifts the shaft and carries it on a wedge of oil, which grows thicker as you raise the speed.',
		controls: [ 'slider' ],
		build( container, speedEl ) {

			const P = palette(), LAYERS = 5, DASHES = 14, SAMPLES = 48;
			const oil = [ withAlpha( P.c0, 0.55 ), withAlpha( P.c0, 0.36 ) ], flow = shade( P.c0, 0.5 ), oilText = shade( P.c0, 0.5 ), oilHalo = '#EFD27A', iron = shade( IRON, 0.62 ), hatch = shade( IRON, 0.8 ), steel = shade( STEEL, 0.6 );
			const lobe = withAlpha( P.c5, 0.26 ), mark = withAlpha( P.ink, 0.08 ), muted = { color: P.muted, size: 0, weight: 400, align: 'right' };
			const fig = new Figure( container, {
				aspect: 1.2,
				animated: true,
				label: 'A journal turning in its bearing, floating on layers of oil that it drags into a wedge',
				params: { speed: 0.5, turned: 0 },
				update( f, dt ) {

					f.params.turned = ( f.params.turned + dt * f.params.speed * 2.6 ) % ( TAU * 10 );

				},
				draw( f, ctx ) {

					const w = f.width, h = f.height, cx = w / 2, cy = h * 0.49, Rb = Math.min( w, h ) * 0.36, Rj = Rb * 0.8, c = Rb - Rj, Ro = Rb * 1.17;
					const speed = f.params.speed, turned = f.params.turned, e = eccentricity( speed * 0.64 ), attitude = Math.atan2( Math.PI * Math.sqrt( 1 - e * e ), 4 * e );
					// the journal sinks under the load and is carried sideways, the way it turns
					const ex = c * e * Math.sin( attitude ), ey = c * e * Math.cos( attitude ), thin = Math.atan2( ey, ex ), jx = cx + ex, jy = cy + ey, size = labelSize( 17 );

					// the bearing: a hatched ring split into its two halves
					ctx.save();
					ctx.beginPath();
					ctx.arc( cx, cy, Ro, 0, TAU );
					ctx.arc( cx, cy, Rb, 0, TAU, true );
					ctx.fillStyle = IRON;
					ctx.fill();
					ctx.clip();
					ctx.beginPath();
					for ( let d = - Ro * 3; d < Ro; d += 9 ) {

						ctx.moveTo( cx + d, cy + Ro );
						ctx.lineTo( cx + d + Ro * 2, cy - Ro );

					}

					ctx.strokeStyle = hatch;
					ctx.lineWidth = 1.2;
					ctx.stroke();
					ctx.restore();
					line( ctx, cx - Ro, cy, cx - Rb, cy, iron, 1.5 );
					line( ctx, cx + Rb, cy, cx + Ro, cy, iron, 1.5 );
					circle( ctx, cx, cy, Ro, null, iron, 1.5 );

					// the oil, in layers from the bearing in to the journal
					circle( ctx, cx, cy, Rb, P.paper );
					for ( let k = 0; k < LAYERS; k ++ ) circle( ctx, cx + ex * k / LAYERS, cy + ey * k / LAYERS, Rb - c * k / LAYERS, oil[ k % 2 ] );
					circle( ctx, cx, cy, Rb, null, iron, 1.5 );

					// each layer turns at its share of the journal's speed
					ctx.strokeStyle = ctx.fillStyle = flow;
					ctx.lineWidth = 1.5;
					for ( let k = 0; k < LAYERS; k ++ ) {

						const share = ( k + 0.5 ) / LAYERS, lx = cx + ex * share, ly = cy + ey * share, r = Rb - c * share;
						for ( let i = 0; i < DASHES; i ++ ) {

							const a = i / DASHES * TAU - turned * share, b = a - 0.17, room = 1 - e * Math.cos( b - thin );
							ctx.globalAlpha = smoothstep( 0.22, 0.6, room );
							ctx.beginPath();
							ctx.arc( lx, ly, r, a, b, true );
							ctx.stroke();
							// an arrowhead on the leading end
							const px = lx + r * Math.cos( b ), py = ly + r * Math.sin( b ), tx = Math.sin( b ), ty = - Math.cos( b );
							ctx.beginPath();
							ctx.moveTo( px + tx * 5, py + ty * 5 );
							ctx.lineTo( px - ty * 2.6, py + tx * 2.6 );
							ctx.lineTo( px + ty * 2.6, py - tx * 2.6 );
							ctx.fill();

						}

					}

					ctx.globalAlpha = 1;

					// the journal, with a mark that turns with it
					circle( ctx, jx, jy, Rj, STEEL, steel, 1.5 );
					ctx.beginPath();
					ctx.arc( jx, jy, Rj * 0.3, - turned, - turned - 4.4, true );
					ctx.strokeStyle = mark;
					ctx.lineWidth = Rj * 0.09;
					ctx.lineCap = 'butt';
					ctx.stroke();
					ctx.lineCap = 'round';
					const ha = - turned - 4.4, hx = jx + Rj * 0.3 * Math.cos( ha ), hy = jy + Rj * 0.3 * Math.sin( ha ), ux = Math.sin( ha ), uy = - Math.cos( ha ), head = Rj * 0.12;
					ctx.beginPath();
					ctx.moveTo( hx + ux * head * 1.5, hy + uy * head * 1.5 );
					ctx.lineTo( hx - uy * head, hy + ux * head );
					ctx.lineTo( hx + uy * head, hy - ux * head );
					ctx.fillStyle = mark;
					ctx.fill();

					// pressure in the narrowing half of the film, scaled so that it always carries the same load,
					// though a sharp peak is drawn no deeper than part of the way into the journal
					let lift = 0, peak = 1e-6;
					for ( let i = 1; i < SAMPLES; i ++ ) {

						const q = i / SAMPLES * Math.PI, m = 1 + e * Math.cos( q ), p = e * Math.sin( q ) / ( m * m * m );
						lift += p * Math.sin( thin + Math.PI - q );
						peak = Math.max( peak, p );

					}

					const shown = smoothstep( 0.01, 0.09, speed ), gain = lift > 1e-6 ? Math.min( Rj * 0.42 * SAMPLES / Math.PI / lift, Rj * 0.4 / peak ) : 0;
					if ( shown > 0 ) {

						ctx.globalAlpha = shown;
						ctx.beginPath();
						ctx.arc( jx, jy, Rj, thin + Math.PI, thin, true );
						for ( let i = SAMPLES; i >= 0; i -- ) {

							const q = i / SAMPLES * Math.PI, m = 1 + e * Math.cos( q ), a = thin + Math.PI - q, r = Rj - gain * e * Math.sin( q ) / ( m * m * m );
							ctx.lineTo( jx + r * Math.cos( a ), jy + r * Math.sin( a ) );

						}

						ctx.closePath();
						ctx.fillStyle = lobe;
						ctx.fill();
						ctx.strokeStyle = P.c5;
						ctx.lineWidth = 1.5;
						ctx.stroke();
						for ( let i = 4; i < SAMPLES; i += 5 ) {

							const q = i / SAMPLES * Math.PI, m = 1 + e * Math.cos( q ), a = thin + Math.PI - q, depth = gain * e * Math.sin( q ) / ( m * m * m );
							if ( depth > 9 ) arrow( ctx, jx + Rj * Math.cos( a ), jy + Rj * Math.sin( a ), jx + ( Rj - depth ) * Math.cos( a ), jy + ( Rj - depth ) * Math.sin( a ), P.c5, { width: 1.5, headWidth: 6, headLength: 7 } );

						}

						label( ctx, 'oil pressure', jx - Rj * 0.44, jy + Rj * 0.22, { color: P.c5, size, haloColor: STEEL } );
						ctx.globalAlpha = 1;

					}

					// the load on the shaft, and the two centres
					arrow( ctx, jx, jy, jx, jy + Rj * 0.4, P.ink, { width: 3, headWidth: 11, headLength: 12 } );
					circle( ctx, jx, jy, 3.5, P.ink );
					line( ctx, cx - 5, cy, cx + 5, cy, P.muted, 1.2 );
					line( ctx, cx, cy - 5, cx, cy + 5, P.muted, 1.2 );
					label( ctx, 'load', jx + 12, jy + Rj * 0.2, { color: P.ink, size, align: 'left', haloColor: STEEL } );
					label( ctx, 'journal', jx, jy - Rj * 0.58, { color: P.text, size, haloColor: STEEL } );
					label( ctx, 'bearing', cx, cy - ( Rb + Ro ) / 2, { color: P.text, size, haloColor: IRON } );
					const gap = Rb - c * ( 1 + e ) / 2;
					label( ctx, 'oil', cx - gap * Math.cos( thin ), cy - gap * Math.sin( thin ), { color: oilText, size, haloColor: oilHalo } );
					muted.size = labelSize( 14 );
					label( ctx, 'the gap is drawn far wider than it is', w - 6, h - muted.size * 0.8, muted );

				}
			} );
			fig.slider( speedEl, 'speed', { label: 'Speed of the journal', value: 0.5, color: P.c0, format: ( t ) => `${ Math.round( t * 100 ) } percent of full speed` } );
			return fig;

		}
	},
	{
		id: 'crank-in-block',
		title: 'The block',
		text: 'The block is the casting that holds everything in line: here it is cut open along the crankshaft, so that you can see the five walls that carry the main bearings, the four bores the pistons run in and the jacket around them through which the coolant flows.',
		controls: [],
		build( container ) {

			const { engine, scene, camera, control, frame } = engineStage( { cylinders: 4, valveTrain: false, flywheel: false, gas: false, plugs: false, injectors: false }, { euler: [ 0.3, 0.85, 0 ], half: 286, centre: [ 0, 134, 14 ] } );
			engine.cut( 'along' );
			return new Figure( container, {
				aspect: 1.1,
				animated: true,
				control,
				label: 'A four-cylinder block and head cut open along the crankshaft, with the crank, rods and pistons running inside',
				params: { angle: 0 },
				update: turn,
				draw( f ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );

				}
			} );

		}
	},
	{
		id: 'stroke-limits',
		title: 'Stroke and dead centres',
		text: 'As the <span class="naz-c2">crank</span> goes round, the piston travels between two limits, top dead centre where the pin stands straight above the shaft and bottom dead centre half a turn later, and the distance between them is the stroke, which is always twice the throw of the crank.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), E = ENGINE, HALF = 244, CX = 82, CY = 132;
			const { engine, scene, camera, frame } = engineStage( { cylinders: 1, valveTrain: false, gas: false, plugs: false, injectors: false }, { euler: [ 0, 0, 0 ], drag: false, half: HALF, centre: [ CX, CY, 0 ] } );
			engine.cut( 'across' );
			const top = E.throw + E.rod + E.crown, bottom = top - 2 * E.throw, veil = withAlpha( P.paper, 0.6 ), rule = withAlpha( P.ink, 0.75 ), left = { color: P.text, size: 0, align: 'left' }, gold = shade( P.c0, 0.6 );
			const fig = new Figure( container, {
				aspect: 1.1,
				label: 'One cylinder cut open, with lines at the top and bottom of the piston\'s travel, the stroke between them and the crank angle',
				params: { angle: 60 * DEG },
				draw( f, ctx ) {

					const theta = f.params.angle;
					engine.pose( theta, 0 );
					frame( f );
					f.renderScene( scene, camera );

					// the view is square on, so model millimetres map straight to pixels
					const k = f.height / 2 / HALF, ox = f.width / 2 - CX * k, oy = f.height / 2 + CY * k, size = labelSize( 17 );
					const yt = oy - top * k, yb = oy - bottom * k, x0 = ox - E.bore / 2 * k, x1 = ox + 136 * k, xd = ox + 124 * k, ym = ( yt + yb ) / 2;
					line( ctx, x0, yt, x1, yt, rule, 1.5, [ 6, 4 ] );
					line( ctx, x0, yb, x1, yb, rule, 1.5, [ 6, 4 ] );
					arrow( ctx, xd, ym, xd, yt + 1, P.ink, { width: 1.5, headWidth: 8, headLength: 10 } );
					arrow( ctx, xd, ym, xd, yb - 1, P.ink, { width: 1.5, headWidth: 8, headLength: 10 } );
					left.size = size;
					label( ctx, 'top dead centre', x1 + 7, yt, left );
					label( ctx, 'bottom dead centre', x1 + 7, yb, left );
					label( ctx, 'stroke', xd + 9, ym - size * 0.62, left );
					label( ctx, `${ 2 * E.throw } mm`, xd + 9, ym + size * 0.62, left );

					// where the crown is now, on the stroke's scale
					const yc = oy - ( engine.cylinders[ 0 ].piston.position.y + E.crown ) * k;
					ctx.beginPath();
					ctx.moveTo( xd - 3, yc );
					ctx.lineTo( xd - 13, yc - 5.5 );
					ctx.lineTo( xd - 13, yc + 5.5 );
					ctx.closePath();
					ctx.fillStyle = P.c0;
					ctx.fill();
					ctx.strokeStyle = gold;
					ctx.lineWidth = 1;
					ctx.stroke();

					// the crank angle, swept from straight up to where the pin is
					const r = E.throw * k, sweep = Math.min( theta, TAU ), end = - Math.PI / 2 - sweep, mid = - Math.PI / 2 - sweep / 2;
					ctx.beginPath();
					ctx.moveTo( ox, oy );
					ctx.arc( ox, oy, r, - Math.PI / 2, end, true );
					ctx.closePath();
					ctx.fillStyle = veil;
					ctx.fill();
					ctx.beginPath();
					ctx.arc( ox, oy, r, - Math.PI / 2, end, true );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 1.5;
					ctx.stroke();
					line( ctx, ox, oy, ox, oy - r - 10, P.ink, 1.5, [ 5, 4 ] );
					line( ctx, ox, oy, ox + r * Math.cos( end ), oy + r * Math.sin( end ), P.ink, 2 );
					circle( ctx, ox, oy, 3.5, P.ink );
					circle( ctx, ox + r * Math.cos( end ), oy + r * Math.sin( end ), 3.5, P.ink );
					label( ctx, `${ Math.round( theta / DEG ) }°`, ox + ( r + size * 1.35 ) * Math.cos( mid ), oy + ( r + size * 1.35 ) * Math.sin( mid ), { color: P.ink, size: labelSize( 19 ), weight: 600 } );

				}
			} );
			fig.slider( angleEl, 'angle', { label: 'Crank angle', map: ( t ) => t * TAU, unmap: ( a ) => a / TAU, color: P.c2, format: ( t ) => `${ Math.round( t * 360 ) } degrees` } );
			return fig;

		}
	},
	{
		id: 'displacement',
		title: 'Displacement',
		text: 'The space a piston sweeps through between its two dead centres is the <span class="naz-c5">displacement</span> of its cylinder, a cylinder as wide as the bore and as tall as the stroke, and the four of them added together give the figure by which an engine is known, two litres for this one.',
		controls: [],
		build( container ) {

			const P = palette(), E = ENGINE, { engine, scene, camera, control, frame } = engineStage( BARE, { euler: [ 0.26, 0.9, 0 ], half: 205, centre: [ 0, 74, 24 ] } );
			const top = E.throw + E.rod + E.crown, stroke = 2 * E.throw, each = Math.PI / 4 * E.bore * E.bore * stroke / 1000; // cm³
			const text = `${ engine.cylinderCount } × ${ Math.round( each ) } cm³ = ${ ( each * engine.cylinderCount / 1000 ).toFixed( 1 ) } litres`;
			// one swept volume: a clear cylinder from bottom dead centre up to top dead centre
			const sweptG = parts.revolve( [[ 0, 0 ], [ E.bore / 2 + 0.4, 0 ], [ E.bore / 2 + 0.4, stroke ], [ 0, stroke ]], 72 );
			for ( const z of engine.centres ) {

				const swept = new Mesh( sweptG, new HeadlightMaterial( { color: P.c5, opacity: 0.3, strength: 0.75, cap: 'none' } ) );
				swept.add( inkEdges( sweptG, { color: tint( P.c5, 0.7 ), opacity: 0.8 } ) );
				swept.position.set( 0, top - stroke, z );
				swept.renderOrder = 3;
				engine.root.add( swept );

			}

			return new Figure( container, {
				aspect: 1.25,
				animated: true,
				control,
				label: 'A crankshaft and four pistons running, with the volume each piston sweeps drawn as a clear cylinder',
				params: { angle: 0 },
				update: turn,
				draw( f, ctx ) {

					engine.pose( f.params.angle, f.time );
					frame( f );
					f.renderScene( scene, camera );
					const size = labelSize( 19 );
					label( ctx, text, f.width - 10, f.height - size, { color: P.c5, size, align: 'right' } );

				}
			} );

		}
	},
	{
		id: 'flywheel-starter',
		title: 'Flywheel and starter',
		text: 'A heavy <span class="naz-c5">flywheel</span> bolted to the flange at the back of the crankshaft keeps it turning between one push and the next, and the ring of teeth round its rim is what the small <span class="naz-c2">pinion</span> of the starter motor slides into and turns to get the engine going in the first place.',
		controls: [ 'slider' ],
		build( container, stepEl ) {

			const P = palette(), TEETH = 104, PINION = 12, PITCH = 119; // the radius at which the ring gear's teeth are taken to roll
			const { engine, scene, camera, control, frame } = engineStage( { cylinders: 4, castings: false, valveTrain: false, gas: false, plugs: false, injectors: false }, { euler: [ 0.28, 2.2, 0 ], half: 252, centre: [ - 10, 34, - 52 ] } );
			const seat = engine.flywheel.position.z, rear = seat - 11; // where the flywheel sits, and its rear face

			// six bolts through the flywheel into the flange, heads to the rear
			const boltG = boltGeometry( { radius: 4, length: 31 } );
			const bolts = [ 0, 1, 2, 3, 4, 5 ].map( ( i ) => {

				const bolt = new Group(), body = part( boltG, DARK );
				body.rotation.x = - Math.PI / 2; // shank towards the engine
				bolt.add( body );
				bolt.position.set( 30 * Math.cos( i * TAU / 6 ), 30 * Math.sin( i * TAU / 6 ), rear );
				engine.crank.add( bolt );
				return bolt;

			} );

			// the starter lies beside the crank, low on the side that faces us, and its pinion slides along a keyed shaft
			const module = 2 * PITCH / TEETH, pinionG = parts.spurGearGeometry( { teeth: PINION, module, thickness: 13, bore: 5 } ), reach = PITCH + pinionG.userData.gear.rp, bearing = 205 * DEG;
			const motorG = starterMotorGeometry(), starter = new Group(), motor = new Group(), drive = new Group(), pinion = part( pinionG, P.c2 );
			motor.add( part( motorG.body, DARK ), part( motorG.solenoid, STEEL ) );
			motor.position.z = 36;
			motor.rotation.z = bearing - Math.PI / 2; // the solenoid rides on the side away from the crank
			drive.add( part( parts.keyedShaftGeometry( { radius: 5, length: 54, keyLength: 50 } ).translate( 0, 0, 12 ), STEEL ), pinion );
			starter.add( motor, drive );
			starter.position.set( reach * Math.cos( bearing ), reach * Math.sin( bearing ), seat );
			engine.root.add( starter );
			const tooth = TAU / TEETH, ratio = TEETH / PINION;

			const fig = new Figure( container, {
				aspect: 1.35,
				control,
				label: 'A flywheel being bolted to the crankshaft, and a starter pinion meshing with its ring gear to turn the engine',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t, on = smoothstep( 0.02, 0.28, t ), thrown = smoothstep( 0.6, 0.7, t ), run = Math.max( 0, ( t - 0.72 ) / 0.28 ), theta = TAU * run * run;
					engine.flywheel.position.z = seat - 80 * ( 1 - on );
					for ( let i = 0; i < bolts.length; i ++ ) {

						// each bolt waits behind its hole, then goes in a turn for every pitch of its thread
						const out = 40 * ( 1 - smoothstep( 0.32 + i * 0.02, 0.46 + i * 0.02, t ) );
						bolts[ i ].position.z = rear - 80 * ( 1 - on ) - out;
						bolts[ i ].rotation.z = out / 1.68 * TAU;

					}

					engine.pose( theta, 0 );
					// a tooth of the pinion points at the crank whenever a gap of the ring gear faces the pinion
					drive.rotation.z = bearing + Math.PI - ( theta - bearing + 0.76 * tooth ) * ratio;
					pinion.position.z = 24 * ( 1 - thrown );
					frame( f );
					f.renderScene( scene, camera );
					caption( f, ctx, FLYWHEEL_STEPS, t, P.text );

				}
			} );
			fig.slider( stepEl, 't', { label: 'Fitting the flywheel and starting', value: 0, color: P.c5, format: ( t ) => `${ Math.round( t * 100 ) } percent` } );
			return fig;

		}
	}
];
